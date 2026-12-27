// Passkey smart wallet. The sponsor pays fees, so the wallet never needs XLM.
import { contract } from '@stellar/stellar-sdk';
import { Buffer } from 'buffer';
import { IndexedDBStorage, SmartAccountKit } from 'smart-account-kit';
import { api, type Config, type ExitPrice, type Vault } from './api.ts';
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
export async function vaultCall(c: Config, method: 'deposit' | 'withdraw' | 'withdraw_early' | 'fund_reserve' | 'fund_buffer', args: Record<string, unknown>) {
  const client = await contract.Client.from({ contractId: c.vault, rpcUrl: c.rpcUrl, networkPassphrase: c.passphrase });
  const tx = await (client as any)[method](args);
  const result = await getKit(c).signAndSubmit(tx);
  if (!result.success) throw new Error(result.error.message);
  return result.hash;
}

/** True while a round is running or a position is still open. */
export function isLocked(vault: Vault) {
  return Date.now() / 1000 < vault.roundEndsAt || vault.markets.some((m) => m.shortUnits > 0);
}

/**
 * Withdraws between rounds, or unwinds the caller's share during one. Leaving early
 * pays the trading costs, so it accepts 2% under the quote instead of 1%.
 */
export async function withdraw(c: Config, vault: Vault, from: string, shares: bigint) {
  const early = isLocked(vault);
  const quote = (Number(shares) / 1e7) * vault.xvUsdPrice;
  const min_amount = toUnits((quote * (early ? 0.98 : 0.99)).toFixed(7));
  if (!early) return vaultCall(c, 'withdraw', { from, shares, min_amount });
  // Fetched now because Noether rejects a price more than 60 seconds old.
  const atts = (await api<ExitPrice[]>('exit-prices')).map((p) => ({
    asset: p.asset,
    prices: p.prices.map((v) => BigInt(v)),
    pubkeys: p.pubkeys.map((v) => Buffer.from(v, 'hex')),
    round_id: BigInt(p.round_id),
    sigs: p.sigs.map((v) => Buffer.from(v, 'hex')),
    timestamp: BigInt(p.timestamp),
  }));
  return vaultCall(c, 'withdraw_early', { from, shares, min_amount, atts });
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
  if (Number(end) * 1000 <= Date.now()) return; // no round is running
  const date = new Date(Number(end) * 1000).toLocaleString();
  if (!window.confirm(`A round runs until ${date}. Leaving before then costs more, because your share of each position has to be closed. After it ends you have one day to withdraw before the next round. Accept?`)) {
    throw new Error("Deposit cancelled.");
  }
}
