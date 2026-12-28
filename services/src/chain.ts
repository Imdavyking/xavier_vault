import {
  Account, Address, Keypair, Operation, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr,
} from '@stellar/stellar-sdk';
import { env } from './config.ts';
import { signAuth, type HybridSigner } from './pq.ts';

export const server = new rpc.Server(env.rpcUrl, { allowHttp: env.rpcUrl.startsWith('http://') });

export const sym = (s: string) => xdr.ScVal.scvSymbol(s);
export const addr = (a: string) => new Address(a).toScVal();
export const i128 = (v: bigint) => nativeToScVal(v, { type: 'i128' });
export const u32 = (v: number) => nativeToScVal(v, { type: 'u32' });
export const u64 = (v: bigint | number) => nativeToScVal(BigInt(v), { type: 'u64' });
export const bytes = (b: Buffer) => xdr.ScVal.scvBytes(b);
export const bool = (b: boolean) => xdr.ScVal.scvBool(b);
/** A #[contracttype] struct is a map keyed by symbols in sorted order. */
export const struct = (fields: Record<string, xdr.ScVal>) =>
  xdr.ScVal.scvMap(
    Object.keys(fields).sort().map((k) => new xdr.ScMapEntry({ key: sym(k), val: fields[k] })),
  );
/** Which assets the price feed reads from an upstream oracle. */
export const sourceMap = (entries: [string, string][]) =>
  xdr.ScVal.scvMap(
    entries.map(([symbol, oracle]) => new xdr.ScMapEntry({ key: otherAsset(symbol), val: addr(oracle) })),
  );
export const otherAsset = (symbol: string) => xdr.ScVal.scvVec([sym('Other'), sym(symbol)]);

/** Source account for read-only simulation; it never signs or pays. */
const reader = () => new Account(Keypair.random().publicKey(), '0');

function build(source: Account, op: xdr.Operation) {
  return new TransactionBuilder(source, { fee: '1000000', networkPassphrase: env.passphrase })
    .addOperation(op)
    .setTimeout(120)
    .build();
}

/**
 * The public RPC is load balanced, so right after a deploy a node can still be a
 * ledger behind and report the new contract as Storage MissingValue. Only use this
 * around steps that submit nothing.
 */
export async function retryMissing<T>(step: () => Promise<T>, tries = 6, waitMs = 3000): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await step();
    } catch (error) {
      if (attempt >= tries || !/Storage, MissingValue/.test((error as Error).message)) throw error;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
}

export async function readRaw(contract: string, fn: string, args: xdr.ScVal[] = []): Promise<xdr.ScVal> {
  const tx = build(reader(), Operation.invokeContractFunction({ contract, function: fn, args }));
  return retryMissing(async () => {
    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new Error(`${fn}: ${sim.error}`);
    return sim.result!.retval;
  });
}

export async function read<T = any>(contract: string, fn: string, args: xdr.ScVal[] = []): Promise<T> {
  return scValToNative(await readRaw(contract, fn, args)) as T;
}

export type Signer = Keypair | HybridSigner;

export async function send(signer: Signer, op: xdr.Operation) {
  const key = signer instanceof Keypair ? signer : signer.key;
  const fresh = async (operation: xdr.Operation) => build(await server.getAccount(key.publicKey()), operation);
  const prepared = await retryMissing(async () => {
    let tx = await fresh(op);
    if (!(signer instanceof Keypair)) tx = await fresh(await authorize(tx, signer));
    return server.prepareTransaction(tx);
  });
  prepared.sign(key);
  return submit(prepared);
}

/**
 * Signs the role's authorization entries. The caller then simulates again with
 * them attached, so the cost of verifying both signatures is in the footprint and fee.
 */
async function authorize(tx: ReturnType<typeof build>, signer: HybridSigner) {
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  const validUntil = sim.latestLedger + 60;
  const auth = await Promise.all(
    (sim.result?.auth ?? []).map((entry) =>
      entry.credentials.type === 'sorobanCredentialsSourceAccount'
        ? entry
        : signAuth(entry, signer, validUntil, env.passphrase),
    ),
  );
  const { func } = tx.operations[0] as Operation.InvokeHostFunction;
  return Operation.invokeHostFunction({ func, auth });
}

export async function submit(tx: Parameters<typeof server.sendTransaction>[0]) {
  // TRY_AGAIN_LATER means the RPC did not queue it, so the same signed transaction can be sent again.
  let sent = await server.sendTransaction(tx);
  for (let attempt = 1; sent.status === 'TRY_AGAIN_LATER' && attempt <= 6; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
    sent = await server.sendTransaction(tx);
  }
  if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') {
    throw new Error(`submission ${sent.status}: ${sent.errorResult?.toXdr('base64') ?? ''}`);
  }
  const result = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (result.status !== 'SUCCESS') throw new Error(`transaction ${sent.hash} ${result.status}`);
  return {
    hash: sent.hash,
    value: result.returnValue ? scValToNative(result.returnValue) : undefined,
  };
}

export const invoke = (signer: Signer, contract: string, fn: string, args: xdr.ScVal[] = []) =>
  send(signer, Operation.invokeContractFunction({ contract, function: fn, args }));

/** Unsigned, simulated transaction for the account holder to sign. */
export async function prepareUnsigned(source: string, contract: string, fn: string, args: xdr.ScVal[]) {
  const account = await server.getAccount(source);
  const tx = build(account, Operation.invokeContractFunction({ contract, function: fn, args }));
  return (await server.prepareTransaction(tx)).toXdr();
}
