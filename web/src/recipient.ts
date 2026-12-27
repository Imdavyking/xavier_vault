// Checks a hand-typed Stellar recipient before USDC is burned for it. A burn
// can't be undone, so reject anything that could not receive the funds.
import { Asset, StrKey } from '@stellar/stellar-sdk';
import type { Config } from './api.ts';

const HORIZON = 'https://horizon-testnet.stellar.org';
const USDC_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
// Contracts that would keep the USDC for good: the CCTP forwarder and the USDC token.
const NOT_RECIPIENTS = [
  'CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ',
  'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
];

/** Why this address can't be used, or null if it looks right. Includes the checksum. */
export function addressProblem(value: string): string | null {
  const known = StrKey.isValidContract(value)
    || StrKey.isValidEd25519PublicKey(value)
    || StrKey.isValidMed25519PublicKey(value);
  if (!known) return 'That is not a valid Stellar address. Copy it again and paste the whole thing.';
  if (NOT_RECIPIENTS.includes(value)) return 'That is a system contract, not a wallet.';
  return null;
}

/** Classic accounts (G or M) must exist and trust USDC before they can receive it. */
export async function assertCanReceive(value: string): Promise<void> {
  const problem = addressProblem(value);
  if (problem) throw new Error(problem);
  if (value.startsWith('C')) return;

  const account = value.startsWith('M')
    ? StrKey.encodeEd25519PublicKey(StrKey.decodeMed25519PublicKey(value).subarray(0, 32))
    : value;
  const res = await fetch(`${HORIZON}/accounts/${account}`);
  if (res.status === 404) throw new Error('That account does not exist on Stellar testnet. Fund it with XLM first.');
  if (!res.ok) throw new Error('Could not check that account on Stellar. Try again.');
  const { balances } = (await res.json()) as { balances: { asset_code?: string; asset_issuer?: string }[] };
  if (!balances.some((b) => b.asset_code === 'USDC' && b.asset_issuer === USDC_ISSUER)) {
    throw new Error('That account has no USDC trustline. Add Circle testnet USDC to it, then try again.');
  }
}

export type SendAsset = 'XLM' | 'USDC' | 'xvUSD';

export const tokenOf = (c: Config, asset: SendAsset) =>
  asset === 'xvUSD' ? c.vault : asset === 'USDC' ? c.usd.contract : Asset.native().contractId(c.passphrase);

/** Stops a send that would fail or strand the money. */
export async function assertCanSend(c: Config, asset: SendAsset, from: string, to: string): Promise<void> {
  const problem = addressProblem(to);
  if (problem) throw new Error(problem);
  if (to.startsWith('M')) throw new Error('Use a G or C address. Addresses starting with M are not supported.');
  if (to === from) throw new Error('That is this wallet. Enter another address.');
  const system = [c.vault, c.desk, c.router, c.priceFeed, tokenOf(c, 'USDC'), tokenOf(c, 'XLM')];
  if (system.includes(to)) throw new Error('That is a system contract, not a wallet.');
  // Contracts need no setup, and neither does xvUSD, which is a contract token.
  if (to.startsWith('C') || asset === 'xvUSD') return;
  if (asset === 'USDC') return assertCanReceive(to);
  const res = await fetch(`${HORIZON}/accounts/${to}`);
  if (res.status === 404) throw new Error('That account does not exist on Stellar testnet yet.');
  if (!res.ok) throw new Error('Could not check that account on Stellar. Try again.');
}
