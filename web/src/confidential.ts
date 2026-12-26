// Private balances for a passkey wallet, on OpenZeppelin's confidential token.
// Amounts and balances are hidden on chain. Addresses are not.
import {
  ChainClient,
  CircuitProver,
  LocalStorageStore,
  StateDivergedError,
  StateEngine,
  StateUnverifiedError,
  addressToField,
  buildRegisterWitness,
  buildTransferWitness,
  buildWithdrawWitness,
  deriveKeys,
  deriveSkFromRoot,
  encodeRegisterData,
  encodeTransferData,
  encodeWithdrawData,
  setUltraHonkBackendLoader,
} from 'stellar-confidential-token-sdk';
import initAcvm from '@noir-lang/acvm_js';
import acvmWasm from '@noir-lang/acvm_js/web/acvm_js_bg.wasm?url';
import initAbi from '@noir-lang/noirc_abi';
import abiWasm from '@noir-lang/noirc_abi/web/noirc_abi_wasm_bg.wasm?url';
import registerCircuit from 'stellar-confidential-token-sdk/circuits/register.json';
import transferCircuit from 'stellar-confidential-token-sdk/circuits/transfer.json';
import withdrawCircuit from 'stellar-confidential-token-sdk/circuits/withdraw.json';
import type { Config } from './api.ts';
import { addressProblem } from './recipient.ts';
import * as wallet from './wallet.ts';

export type PrivateAsset = 'XLM' | 'xvUSD';

/** Amounts in 7-decimal units. `pending` has arrived but is not yet merged. */
export type PrivateBalance = { registered: false } | { registered: true; spendable: bigint; pending: bigint };

const AUDITOR_ID = 0;

// bb.js is loaded from /vendor as is; `new Function` hides the import from the bundler.
const nativeImport = new Function('url', 'return import(url)') as (url: string) => Promise<any>;
setUltraHonkBackendLoader(async () => (await nativeImport('/vendor/bb/index.js')).UltraHonkBackend);

let noir: Promise<unknown> | undefined;
async function prove(circuit: object, inputs: Record<string, string>) {
  noir ??= Promise.all([initAcvm({ module_or_path: acvmWasm }), initAbi({ module_or_path: abiWasm })]);
  await noir;
  const prover = new CircuitProver(circuit as ConstructorParameters<typeof CircuitProver>[0]);
  try {
    return (await prover.prove(inputs)).proof;
  } finally {
    await prover.destroy();
  }
}

// The secret every private key comes from. Kept in memory only.
let unlocked: { account: string; root: Uint8Array } | undefined;

/**
 * A smart wallet has no Stellar secret key to derive from, so the passkey's PRF
 * output is used: the same passkey gives the same 32 bytes on every device it
 * syncs to, and nothing has to be stored.
 */
async function rootFor(account: string, credentialId: string): Promise<Uint8Array> {
  if (unlocked?.account === account) return unlocked.root;
  const id = Uint8Array.from(atob(credentialId.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const credential = (await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{ type: 'public-key', id }],
      userVerification: 'required',
      extensions: { prf: { eval: { first: new TextEncoder().encode('xavier/confidential/v1') } } },
    },
  })) as PublicKeyCredential | null;
  const first = credential?.getClientExtensionResults().prf?.results?.first;
  if (!first) throw new Error('This passkey or browser cannot hold private keys (no WebAuthn PRF). Try another device.');
  const root = new Uint8Array(first as ArrayBuffer);
  unlocked = { account, root };
  return root;
}

export async function open(c: Config, asset: PrivateAsset) {
  const deployed = c.confidential;
  if (!deployed) throw new Error('Private transfers are not set up on this site yet.');
  const token = deployed.tokens[asset];
  const { account, credentialId } = await wallet.session(c);
  const client = new ChainClient({
    rpcUrl: c.rpcUrl,
    networkPassphrase: c.passphrase,
    contracts: { token, verifier: deployed.verifier, auditor: deployed.auditor },
  });
  const addrF = addressToField(token);
  const root = await rootFor(account, credentialId);
  const keys = deriveKeys(deriveSkFromRoot(root, addrF, addressToField(account)).sk, addrF);
  const engine = new StateEngine({
    client,
    keys,
    address: account,
    fromLedger: deployed.fromLedger,
    store: new LocalStorageStore(`xavier:private:${token}:`),
  });

  async function onChain() {
    const found = await client.confidentialBalance(account);
    if (found && !found.spendingKey.equals(keys.Y)) {
      throw new Error('This passkey does not match the private balance on this wallet.');
    }
    return found;
  }

  async function sync() {
    for (let attempt = 1; ; attempt++) {
      try {
        return await engine.sync();
      } catch (error) {
        if (error instanceof StateDivergedError) {
          // The network keeps events for about a week, so a browser that was
          // away longer, or is new, can't rebuild the balance from them.
          throw new Error('This browser is missing part of your private history. Use the browser you used before.');
        }
        if (!(error instanceof StateUnverifiedError) || attempt >= 3) throw error;
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
  }

  async function balance(): Promise<PrivateBalance> {
    if (!(await onChain())) return { registered: false };
    const state = await sync();
    return { registered: true, spendable: state.spendable.v, pending: state.receiving.v };
  }

  /** Merges received funds first if the spendable balance can't cover `amount`. */
  async function spendable(amount: bigint) {
    let state = await sync();
    if (state.spendable.v < amount) {
      if (state.spendable.v + state.receiving.v < amount) throw new Error('That is more than your private balance.');
      await wallet.tokenCall(c, token, 'merge', { account });
      state = await sync();
    }
    return engine.spendableForProof();
  }

  return {
    balance,

    async register() {
      const witness = buildRegisterWitness(keys, account);
      const proof = await prove(registerCircuit, witness.inputs);
      return wallet.tokenCall(c, token, 'register', {
        account,
        auditor_id: AUDITOR_ID,
        data: encodeRegisterData(witness, proof).bytes(),
      });
    },

    /** Public to private. The amount of this step is visible on chain. */
    moveIn: (amount: bigint) => wallet.tokenCall(c, token, 'deposit', { from: account, to: account, amount }),

    /** Private to public. The amount of this step is visible on chain. */
    async moveOut(amount: bigint) {
      const me = (await onChain())!;
      const opening = await spendable(amount);
      const witness = buildWithdrawWitness({ keys, ...opening, amount, kAudS: await client.auditorKey(me.auditorId) });
      const proof = await prove(withdrawCircuit, witness.inputs);
      return wallet.tokenCall(c, token, 'withdraw', {
        from: account,
        to: account,
        amount,
        data: encodeWithdrawData(witness, proof).bytes(),
      });
    },

    async send(to: string, amount: bigint) {
      const problem = addressProblem(to);
      if (problem) throw new Error(problem);
      if (to === account) throw new Error('That is this wallet. Enter another address.');
      const them = await client.confidentialBalance(to);
      if (!them) throw new Error(`That address has not turned on private ${asset} yet. Ask them to, or send publicly.`);
      const me = (await onChain())!;
      const opening = await spendable(amount);
      const witness = buildTransferWitness({
        keys,
        ...opening,
        amount,
        pvkB: them.viewingPublicKey,
        kAudR: await client.auditorKey(them.auditorId),
        kAudS: await client.auditorKey(me.auditorId),
      });
      const proof = await prove(transferCircuit, witness.inputs);
      return wallet.tokenCall(c, token, 'confidential_transfer', {
        from: account,
        to,
        data: encodeTransferData(witness, proof).bytes(),
      });
    },
  };
}
