// The source-chain half of a CCTP transfer: approve USDC, then burn it with
// Stellar as the destination. Loaded only when someone uses it.
import { StrKey } from '@stellar/stellar-sdk';
import { createPublicClient, createWalletClient, custom, parseAbi, parseUnits, type EIP1193Provider } from 'viem';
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

const erc20 = parseAbi(['function approve(address spender, uint256 amount) returns (bool)']);
const messenger = parseAbi([
  'function depositForBurnWithHook(uint256 amount, uint32 destinationDomain, bytes32 mintRecipient, address burnToken, bytes32 destinationCaller, uint256 maxFee, uint32 minFinalityThreshold, bytes hookData)',
]);

/** Fast transfer if Circle quotes it, otherwise standard with no fee. */
async function terms(domain: number, amount: bigint) {
  const quoted = await api<{ finalityThreshold: number; minimumFee: number }[]>(`cctp/fee?domain=${domain}`).catch(() => []);
  const fast = Array.isArray(quoted) ? quoted.find((q) => q.finalityThreshold === 1000) : undefined;
  if (!fast) return { threshold: 2000, maxFee: 0n };
  // minimumFee is in basis points and may be fractional; allow a little headroom.
  const maxFee = (amount * BigInt(Math.ceil(fast.minimumFee * 120)) + 999_999n) / 1_000_000n;
  return { threshold: 1000, maxFee };
}

export async function burn(domain: number, text: string, recipient: string): Promise<`0x${string}`> {
  const provider = (window as { ethereum?: EIP1193Provider }).ethereum;
  if (!provider) throw new Error('No EVM wallet found. Open this page in a browser with one installed.');
  const from = CHAINS.find((c) => c.domain === domain)!;
  const amount = parseUnits(text, 6);
  if (amount <= 0n) throw new Error('Enter an amount.');

  const wallet = createWalletClient({ chain: from.chain, transport: custom(provider) });
  const reader = createPublicClient({ chain: from.chain, transport: custom(provider) });
  const [account] = await wallet.requestAddresses();
  try {
    await wallet.switchChain({ id: from.chain.id });
  } catch {
    await wallet.addChain({ chain: from.chain });
  }
  const forwarder = `0x${[...StrKey.decodeContract(FORWARDER)].map((b) => b.toString(16).padStart(2, '0')).join('')}` as const;
  const { threshold, maxFee } = await terms(domain, amount);

  const approval = await wallet.writeContract({
    account, address: from.usdc, abi: erc20, functionName: 'approve', args: [TOKEN_MESSENGER, amount],
  });
  await reader.waitForTransactionReceipt({ hash: approval });
  // Both mint recipient and caller must be the forwarder, or the funds are lost.
  const hash = await wallet.writeContract({
    account, address: TOKEN_MESSENGER, abi: messenger, functionName: 'depositForBurnWithHook',
    args: [amount, STELLAR_DOMAIN, forwarder, from.usdc, forwarder, maxFee, threshold, forwarderHookData(recipient)],
  });
  return hash;
}
