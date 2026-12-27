// Passkey smart wallet. The sponsor pays fees, so the wallet never needs XLM.
import { contract } from '@stellar/stellar-sdk';
import { IndexedDBStorage, SmartAccountKit } from 'smart-account-kit';
import type { Config } from './api.ts';
import { assertCanSend, tokenOf, type SendAsset } from './recipient.ts';

let kit: SmartAccountKit | undefined;

function getKit(c: Config) {
  kit ??= new SmartAccountKit({
    rpcUrl: c.rpcUrl,
    networkPassphrase: c.passphrase,
    accountWasmHash: c.accountWasmHash,
    webauthnVerifierAddress: c.webauthnVerifier,
    relayerUrl: `${location.origin}/api/sponsor`,
    storage: new IndexedDBStorage(),
    rpName: 'Xavier',
  });
  return kit;
}

export async function restore(c: Config): Promise<string | null> {
  return (await getKit(c).connectWallet())?.contractId ?? null;
}

export async function signIn(c: Config): Promise<string> {
  const found = await getKit(c).connectWallet({ prompt: true });
  if (!found) throw new Error('No wallet found for that passkey. Create one instead.');
  return found.contractId;
}

export async function create(c: Config): Promise<string> {
  const made = await getKit(c).createWallet('Xavier', 'Depositor', { autoSubmit: true });
  if (made.submitResult && !made.submitResult.success) throw new Error(made.submitResult.error.message);
  return made.contractId;
}

export async function signOut(c: Config) {
  await getKit(c).disconnect();
}

/** Builds the vault call, asks for the passkey once, and submits it. */
export async function vaultCall(c: Config, method: 'deposit' | 'withdraw' | 'fund_reserve' | 'fund_buffer', args: Record<string, unknown>) {
  const client = await contract.Client.from({ contractId: c.vault, rpcUrl: c.rpcUrl, networkPassphrase: c.passphrase });
  const tx = await (client as any)[method](args);
  const result = await getKit(c).signAndSubmit(tx);
  if (!result.success) throw new Error(result.error.message);
  return result.hash;
}

/** Sends XLM, USDC or xvUSD from the passkey wallet to another address. */
export async function send(c: Config, asset: SendAsset, to: string, amount: string) {
  const smart = getKit(c);
  const from = (await smart.connectWallet())?.contractId;
  if (!from) throw new Error('Sign in first.');
  await assertCanSend(c, asset, from, to);
  const result = await smart.transfer(tokenOf(c, asset), to, Number(amount));
  if (!result.success) throw new Error(result.error.message);
  return result.hash;
}

/** Decimal string to 7-decimal integer, without floating point. */
export function toUnits(text: string): bigint {
  const match = /^(\d{1,12})(?:\.(\d{1,7}))?$/.exec(text.trim());
  if (!match) throw new Error('Enter an amount like 100 or 25.5.');
  return BigInt(match[1]) * 10_000_000n + BigInt((match[2] ?? '').padEnd(7, '0'));
}

/** The signed-in wallet and the passkey that controls it. */
export async function session(c: Config) {
  const found = await getKit(c).connectWallet();
  if (!found) throw new Error('Sign in first.');
  return { account: found.contractId, credentialId: found.credentialId };
}

/** Asks for the passkey once and submits a call to a confidential token. */
export async function tokenCall(c: Config, token: string, method: string, args: Record<string, unknown>) {
  const client = await contract.Client.from({ contractId: token, rpcUrl: c.rpcUrl, networkPassphrase: c.passphrase });
  const tx = await (client as any)[method](args);
  const result = await getKit(c).signAndSubmit(tx);
  if (!result.success) throw new Error(result.error.message);
  return result.hash;
}

/** If the vault runs in rounds, the user accepts the date their money is locked until. */
export async function acceptRound(c: Config) {
  let end = 0n;
  try {
    const vault = (await contract.Client.from({ contractId: c.vault, rpcUrl: c.rpcUrl, networkPassphrase: c.passphrase })) as any;
    end = (await vault.round_close()).result;
  } catch {
    return; // an older deployment has no rounds
  }
  if (!end) return;
  const date = new Date(Number(end) * 1000).toLocaleString();
  if (!window.confirm(`Your deposit is locked until ${date}. After that you have one day to withdraw before it rolls into the next round. Accept?`)) {
    throw new Error("Deposit cancelled.");
  }
}
