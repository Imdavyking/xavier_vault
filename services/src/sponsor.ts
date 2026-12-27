// Pays fees so passkey users need no XLM. It signs only the envelope, and only
// for wallet creation, the vault's user actions and token sends from smart wallets.
import {
  Address,
  Keypair,
  Operation,
  TransactionBuilder,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";
import { server, submit } from "./chain.ts";
import { env } from "./config.ts";

export interface Allowed {
  vault: string;
  accountWasmHash: string;
  /** Token contracts whose transfers out of a smart wallet are sponsored. */
  tokens: string[];
  /** Confidential tokens whose user actions are sponsored. */
  confidential?: string[];
}
const USER_ACTIONS = new Set(["deposit", "withdraw", "withdraw_early", "transfer", "fund_reserve", "fund_buffer"]);
const CONFIDENTIAL_ACTIONS = new Set(["register", "deposit", "merge", "withdraw", "confidential_transfer"]);
const MAX_FEE = 30_000_000n; // 3 XLM

export function validate(funcXdr: string, authXdr: string[], allowed: Allowed) {
  const func = xdr.HostFunction.fromXdr(funcXdr, "base64") as any;
  const auth = authXdr.map((a) =>
    xdr.SorobanAuthorizationEntry.fromXdr(a, "base64"),
  );
  // Source-account credentials would lend the sponsor's own authority to the caller.
  if (
    auth.some(
      (a) => (a.credentials as any).type === "sorobanCredentialsSourceAccount",
    )
  ) {
    throw new Error("source-account authorisation is not sponsored");
  }
  if (auth.length > 2) throw new Error("too many authorisation entries");

  if (func.type === "hostFunctionTypeInvokeContract") {
    const call = func.invokeContract;
    const target = Address.fromScAddress(call.contractAddress).toString();
    const fn = String(call.functionName);
    // Vault actions: the first argument is the smart wallet acting, with its own
    // authorisation. With none, assembling the transaction fills in the sponsor's.
    const vaultAction =
      target === allowed.vault &&
      USER_ACTIONS.has(fn) &&
      auth.length === 1 &&
      call.args[0]?.type === "scvAddress" &&
      Address.fromScVal(call.args[0]).toString().startsWith("C");
    // Token sends: only out of a contract wallet, signed by one authorisation.
    const walletSend =
      allowed.tokens.includes(target) &&
      fn === "transfer" &&
      auth.length === 1 &&
      call.args.length === 3 &&
      call.args[0].type === "scvAddress" &&
      Address.fromScVal(call.args[0]).toString().startsWith("C");
    // Confidential actions: the first argument is the smart wallet acting.
    const privateAction =
      !!allowed.confidential?.includes(target) &&
      CONFIDENTIAL_ACTIONS.has(fn) &&
      auth.length === 1 &&
      call.args[0]?.type === "scvAddress" &&
      Address.fromScVal(call.args[0]).toString().startsWith("C");
    if (!vaultAction && !walletSend && !privateAction) {
      throw new Error(
        "only vault actions and token sends from a smart wallet are sponsored",
      );
    }
  } else if (func.type === "hostFunctionTypeCreateContractV2") {
    const executable = func.createContractV2.executable;
    const hash =
      executable.type === "contractExecutableWasm"
        ? executable.wasmHash.toString("hex")
        : "";
    if (hash !== allowed.accountWasmHash)
      throw new Error("only the passkey wallet contract can be created");
  } else {
    throw new Error("this operation is not sponsored");
  }
  return { func, auth };
}

let queue: Promise<unknown> = Promise.resolve();

/** Runs jobs that spend the sponsor's sequence number one at a time. */
export function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const job = queue.then(work);
  queue = job.catch(() => undefined);
  return job;
}

export function sponsor(
  key: Keypair,
  funcXdr: string,
  authXdr: string[],
  allowed: Allowed,
) {
  const { func, auth } = validate(funcXdr, authXdr, allowed);
  return inTurn(async () => {
    const account = await server.getAccount(key.publicKey());
    const tx = new TransactionBuilder(account, {
      fee: "100000",
      networkPassphrase: env.passphrase,
    })
      .addOperation(Operation.invokeHostFunction({ func, auth }))
      .setTimeout(120)
      .build();
    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim))
      throw new Error(`simulation failed: ${sim.error}`);
    const prepared = rpc.assembleTransaction(tx, sim).build();
    if (BigInt(prepared.fee) > MAX_FEE)
      throw new Error("fee above the sponsor limit");
    prepared.sign(key);
    return submit(prepared);
  });
}
