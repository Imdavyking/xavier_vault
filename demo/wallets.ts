// The two funded accounts the recording spends from, derived from MASTER_SECRET
// under their own labels so they are the same on every run and never a role key.
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { Asset, Horizon, Keypair, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { createPublicClient, formatEther, formatUnits, http, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { arbitrumSepolia } from 'viem/chains';

export const deployments = JSON.parse(readFileSync(new URL('../deployments.json', import.meta.url), 'utf8'));
const ARB_USDC = '0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d';

export function wallets() {
  const master = process.env.MASTER_SECRET;
  if (!master || master.length < 32) throw new Error('MASTER_SECRET (32+ characters) is required.');
  const derive = (label: string) => createHash('sha256').update(`xavier:${label}:${master}`).digest();
  return {
    stellar: Keypair.fromRawEd25519Seed(derive('demo-agent')),
    evm: privateKeyToAccount(`0x${derive('demo-evm').toString('hex')}`),
  };
}

function say(line: string) {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n\n`);
}

/** Creates the Stellar account and trustline if needed, then checks both wallets can pay for a run. */
export async function preflight(bridgeAmount: number) {
  const { stellar, evm } = wallets();
  const horizon = new Horizon.Server('https://horizon-testnet.stellar.org');
  const usdc = new Asset(deployments.usd.code, deployments.usd.issuer);
  let account = await horizon.loadAccount(stellar.publicKey()).catch((e) => {
    if (e?.response?.status !== 404) throw e;
    return undefined;
  });
  if (!account) {
    const res = await fetch(`https://friendbot.stellar.org?addr=${stellar.publicKey()}`);
    if (!res.ok) throw new Error(`friendbot failed with status ${res.status}`);
    account = await horizon.loadAccount(stellar.publicKey());
  }
  const line = () => account!.balances.find((b: any) => b.asset_code === usdc.code && b.asset_issuer === usdc.issuer);
  if (!line()) {
    const tx = new TransactionBuilder(account, { fee: '100000', networkPassphrase: Networks.TESTNET })
      .addOperation(Operation.changeTrust({ asset: usdc }))
      .setTimeout(120)
      .build();
    tx.sign(stellar);
    await horizon.submitTransaction(tx);
    account = await horizon.loadAccount(stellar.publicKey());
  }
  const stellarUsdc = Number((line() as any).balance);

  const reader = createPublicClient({ chain: arbitrumSepolia, transport: http() });
  const [evmUsdc, eth] = await Promise.all([
    reader.readContract({
      address: ARB_USDC,
      abi: parseAbi(['function balanceOf(address) view returns (uint256)']),
      functionName: 'balanceOf',
      args: [evm.address],
    }),
    reader.getBalance({ address: evm.address }),
  ]);

  say('### Demo wallets');
  say(`Stellar testnet \`${stellar.publicKey()}\`: ${stellarUsdc} USDC (needs 0.1)`);
  say(`Arbitrum Sepolia \`${evm.address}\`: ${formatUnits(evmUsdc, 6)} USDC (needs ${bridgeAmount}), ${formatEther(eth)} ETH (needs 0.0005)`);

  const short: string[] = [];
  if (stellarUsdc < 0.1) short.push('USDC on Stellar testnet (https://faucet.circle.com)');
  if (Number(formatUnits(evmUsdc, 6)) < bridgeAmount) short.push('USDC on Arbitrum Sepolia (https://faucet.circle.com)');
  if (Number(formatEther(eth)) < 0.0005) short.push('ETH on Arbitrum Sepolia (any Arbitrum Sepolia faucet)');
  if (short.length) {
    say(`**Fund the addresses above, then run again.** Missing: ${short.join('; ')}.`);
    throw new Error('demo wallets need funding');
  }
}
