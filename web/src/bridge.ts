// The source-chain half of a CCTP transfer: approve USDC, then burn it with
// Stellar as the destination. Loaded only when someone uses it.
import { StrKey } from '@stellar/stellar-sdk';
import { createPublicClient, createWalletClient, custom, formatEther, formatUnits, http, parseAbi, parseUnits, type EIP1193Provider } from 'viem';
import { arbitrumSepolia, baseSepolia, sepolia } from 'viem/chains';
import { api } from './api.ts';
import { forwarderHookData } from './cctp-encoding.ts';

const TOKEN_MESSENGER = '0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA'; // TokenMessengerV2, testnets
const FORWARDER = 'CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ';
const STELLAR_DOMAIN = 27;

export const CHAINS = [
  { domain: 6, chain: baseSepolia, usdc: '0x036CbD53842c5426634e7929541eC2318f3dCF7e' },
  { domain: 0, chain: sepolia, usdc: '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238' },
  { domain: 3, chain: arbitrumSepolia, usdc: '0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d' },
] as const;

const erc20 = parseAbi([
  'function approve(address spender, uint256 amount) returns (bool)',
  'function balanceOf(address owner) view returns (uint256)',
]);
const messenger = parseAbi([
  'function depositForBurnWithHook(uint256 amount, uint32 destinationDomain, bytes32 mintRecipient, address burnToken, bytes32 destinationCaller, uint256 maxFee, uint32 minFinalityThreshold, bytes hookData)',
]);

function injected(): EIP1193Provider {
  const provider = (window as { ethereum?: EIP1193Provider }).ethereum;
  if (!provider) throw new Error('No EVM wallet found. Open this page in a browser with one installed.');
  return provider;
}

export async function connectEvm(): Promise<string> {
  const [account] = await createWalletClient({ transport: custom(injected()) }).requestAddresses();
  if (!account) throw new Error('No account was shared by your wallet.');
  return account;
}

/** Tells the caller when the user switches account inside the wallet. Returns an unsubscribe. */
export function watchEvmAccount(onChange: (account: string | null) => void): () => void {
  const provider = injected();
  const listener = (accounts: string[]) => onChange(accounts[0] ?? null);
  provider.on?.('accountsChanged', listener);
  return () => provider.removeListener?.('accountsChanged', listener);
}

/** Read over the chain's public RPC, so the wallet doesn't have to switch network. */
export async function evmBalances(domain: number, account: string) {
  const from = CHAINS.find((c) => c.domain === domain)!;
  const reader = createPublicClient({ chain: from.chain, transport: http() });
  const owner = account as `0x${string}`;
  const [usdc, native] = await Promise.all([
    reader.readContract({ address: from.usdc, abi: erc20, functionName: 'balanceOf', args: [owner] }),
    reader.getBalance({ address: owner }),
  ]);
  return { usdc: formatUnits(usdc, 6), native: formatEther(native), symbol: from.chain.nativeCurrency.symbol };
}

/** Fast transfer if Circle quotes it, otherwise standard with no fee. */
async function terms(domain: number, amount: bigint) {
  const quoted = await api<{ finalityThreshold: number; minimumFee: number }[]>(`cctp/fee?domain=${domain}`).catch(() => []);
  const fast = Array.isArray(quoted) ? quoted.find((q) => q.finalityThreshold === 1000) : undefined;
  if (!fast) return { threshold: 2000, maxFee: 0n };
  // minimumFee is in basis points and may be fractional; allow a little headroom.
  const maxFee = (amount * BigInt(Math.ceil(fast.minimumFee * 120)) + 999_999n) / 1_000_000n;
  return { threshold: 1000, maxFee };
}

/** One line with the USDC and native balances on the chain being used. */
async function balancesLine(owner: `0x${string}`, from: typeof CHAINS[number]): Promise<string> {
  const symbol = from.chain.nativeCurrency.symbol;
  const reader = createPublicClient({ chain: from.chain, transport: http() });
  try {
    const [usdc, native] = await Promise.all([
      reader.readContract({ address: from.usdc, abi: erc20, functionName: 'balanceOf', args: [owner] }),
      reader.getBalance({ address: owner }),
    ]);
    return `Balances on ${from.chain.name}: ${formatUnits(usdc, 6)} USDC, ${formatEther(native)} ${symbol}.`;
  } catch {
    return `Could not read your balances on ${from.chain.name}.`;
  }
}

export async function burn(domain: number, text: string, recipient: string): Promise<`0x${string}`> {
  const provider = injected();
  const from = CHAINS.find((c) => c.domain === domain)!;
  const amount = parseUnits(text, 6);
  if (amount <= 0n) throw new Error('Enter an amount.');

  const wallet = createWalletClient({ chain: from.chain, transport: custom(provider) });
  // Reads, fee quotes and receipts use the public RPC: the wallet's own can be flaky.
  const reader = createPublicClient({ chain: from.chain, transport: http() });
  const [account] = await wallet.requestAddresses();
  try {
    await wallet.switchChain({ id: from.chain.id });
  } catch {
    await wallet.addChain({ chain: from.chain });
  }

  const balances = await balancesLine(account, from);
  const current = await wallet.getChainId();
  if (current !== from.chain.id) {
    throw new Error(`MetaMask is on chain ${current}, but this transfer needs ${from.chain.name} (chain ${from.chain.id}). Switch networks in MetaMask and try again. ${balances}`);
  }
  if ((await reader.getBalance({ address: account })) === 0n) {
    throw new Error(`You have no ${from.chain.nativeCurrency.symbol} on ${from.chain.name} to pay the network fee. ${balances}`);
  }

  const forwarder = `0x${[...StrKey.decodeContract(FORWARDER)].map((b) => b.toString(16).padStart(2, '0')).join('')}` as const;
  const { threshold, maxFee } = await terms(domain, amount);
  // Wallets sometimes quote a fee below the current base fee, which their RPC
  // rejects as "Internal JSON-RPC error". Offer double; only the base fee is charged.
  const fees = async () => {
    const quote = await reader.estimateFeesPerGas();
    return { maxFeePerGas: quote.maxFeePerGas * 2n, maxPriorityFeePerGas: quote.maxPriorityFeePerGas };
  };

  // Fixed gas limits mean the wallet never has to estimate gas itself.
  let step = 'approval';
  try {
    const approval = await wallet.writeContract({
      account, address: from.usdc, abi: erc20, functionName: 'approve', args: [TOKEN_MESSENGER, amount],
      gas: 150_000n, ...(await fees()),
    });
    const approved = await reader.waitForTransactionReceipt({ hash: approval });
    if (approved.status !== 'success') throw new Error('The approval reverted on chain.');
    step = 'transfer';

    // Both mint recipient and caller must be the forwarder, or the funds are lost.
    const hash = await wallet.writeContract({
      account, address: TOKEN_MESSENGER, abi: messenger, functionName: 'depositForBurnWithHook',
      args: [amount, STELLAR_DOMAIN, forwarder, from.usdc, forwarder, maxFee, threshold, forwarderHookData(recipient)],
      gas: 500_000n, ...(await fees()),
    });
    return hash;
  } catch (e) {
    throw new Error(`The ${step} failed on ${from.chain.name}. ${readable(e, from.chain.name)} ${balances}`);
  }
}

/** viem's full messages are a wall of call data; keep the part a person can act on. */
function readable(e: unknown, chain: string): string {
  const { shortMessage, details, message } = e as { shortMessage?: string; details?: string; message: string };
  const all = `${shortMessage ?? message} ${details ?? ''}`;
  if (/user (rejected|denied)/i.test(all)) return 'You cancelled the request in your wallet.';
  if (/internal json-rpc error/i.test(all)) {
    return `Your wallet could not send the transaction on ${chain}. Check you have gas there, then try again.`;
  }
  return shortMessage ?? message;
}
