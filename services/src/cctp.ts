// Finishes USDC transfers arriving over Circle CCTP: wait for Circle's attestation,
// then call the forwarder on Stellar. The call is open to anyone and the recipient
// is fixed by the burn, so this relayer cannot redirect funds.
import { StrKey, type Keypair, Operation } from '@stellar/stellar-sdk';
import { bytes, send } from './chain.ts';
import { CCTP } from './config.ts';
import { inTurn } from './sponsor.ts';

const forwarderHex = Buffer.from(StrKey.decodeContract(CCTP.forwarder)).toString('hex');

/** CCTP V2: a 148-byte header, then a 228-byte burn body, then hook data. */
export function checkMessage(message: Buffer, sourceDomain: number) {
  if (message.length < 376 + 32) throw new Error('not a CCTP transfer to Stellar');
  const at = (from: number) => message.subarray(from, from + 32).toString('hex');
  if (message.readUInt32BE(4) !== sourceDomain || message.readUInt32BE(8) !== CCTP.stellarDomain) {
    throw new Error('this transfer is not headed to Stellar');
  }
  // header destinationCaller, body mintRecipient
  if (at(108) !== forwarderHex || at(148 + 36) !== forwarderHex) {
    throw new Error('this transfer does not use the Stellar forwarder');
  }
}

export type Progress = { state: 'waiting' } | { state: 'done'; hash?: string };

const done = new Map<string, string>();

export async function feeFor(sourceDomain: number) {
  const res = await fetch(`${CCTP.irisUrl}/v2/burn/USDC/fees/${sourceDomain}/${CCTP.stellarDomain}`);
  if (!res.ok) throw new Error(`Circle fee lookup failed (${res.status})`);
  return res.json();
}

/** Circle's NonceAlreadyUsed: this message has been received on Stellar before. */
export const alreadyReceived = (error: unknown) => /Error\(Contract, #6908\)/.test((error as Error).message);

export async function complete(key: Keypair, sourceDomain: number, txHash: string): Promise<Progress> {
  const id = `${sourceDomain}:${txHash}`;
  const previous = done.get(id);
  if (previous) return { state: 'done', hash: previous };

  const res = await fetch(`${CCTP.irisUrl}/v2/messages/${sourceDomain}?transactionHash=${txHash}`);
  if (res.status === 404) return { state: 'waiting' };
  if (!res.ok) throw new Error(`Circle attestation lookup failed (${res.status})`);
  const [found] = ((await res.json()) as { messages?: { status: string; message: string; attestation: string }[] }).messages ?? [];
  if (found?.status !== 'complete') return { state: 'waiting' };

  const hex = (v: string) => Buffer.from(v.replace(/^0x/, ''), 'hex');
  const message = hex(found.message);
  checkMessage(message, sourceDomain);

  // Once per transfer, sharing the sponsor's queue.
  const hash = await inTurn(async () => {
    const already = done.get(id);
    if (already) return already;
    try {
      const { hash } = await send(key, Operation.invokeContractFunction({
        contract: CCTP.forwarder, function: 'mint_and_forward', args: [bytes(message), bytes(hex(found.attestation))],
      }));
      done.set(id, hash);
      return hash;
    } catch (error) {
      if (!alreadyReceived(error)) throw error;
      // An earlier call delivered it, so the USDC is there but its hash is unknown.
      return undefined;
    }
  });
  return { state: 'done', hash };
}
