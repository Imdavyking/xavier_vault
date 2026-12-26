// Runs the wallet's witnesses through the compiled circuits, for smart wallet
// (C…) addresses and keys derived from a passkey secret. No proof is generated.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StrKey } from '@stellar/stellar-sdk';
import { Noir } from '@noir-lang/noir_js';
import {
  H, addressToField, buildRegisterWitness, buildTransferWitness, buildWithdrawWitness, deriveKeys, deriveSkFromRoot, scalarMul,
} from 'stellar-confidential-token-sdk';
import { loadCircuit } from 'stellar-confidential-token-sdk/proving/artifacts';
import { auditorScalar } from '../src/config.ts';

const contractId = (byte: number) => StrKey.encodeContract(Buffer.alloc(32, byte));
const token = contractId(9);
const holder = (byte: number) => {
  const account = contractId(byte);
  const addrF = addressToField(token);
  const root = Buffer.alloc(32, byte);
  return { account, keys: deriveKeys(deriveSkFromRoot(root, addrF, addressToField(account)).sk, addrF) };
};
const alice = holder(1);
const bob = holder(2);
const auditor = scalarMul(auditorScalar('a test seed that is at least 32 characters')!, H);
const run = (name: 'register' | 'transfer' | 'withdraw', inputs: Record<string, string>) => new Noir(loadCircuit(name)).execute(inputs);

test('register witness satisfies the circuit', async () => {
  await run('register', buildRegisterWitness(alice.keys, alice.account).inputs);
});

test('transfer and withdraw witnesses satisfy the circuits', async () => {
  // A deposit has no blinding, so the balance after moving in is (amount, 0).
  const transfer = buildTransferWitness({
    keys: alice.keys, v: 100n, r: 0n, amount: 40n, pvkB: bob.keys.PVK, kAudR: auditor, kAudS: auditor,
  });
  await run('transfer', transfer.inputs);
  await run('withdraw', buildWithdrawWitness({ keys: alice.keys, v: transfer.next.v, r: transfer.next.r, amount: 60n, kAudS: auditor }).inputs);
});

test('a balance cannot be overspent', async () => {
  assert.throws(() => buildTransferWitness({
    keys: alice.keys, v: 10n, r: 0n, amount: 11n, pvkB: bob.keys.PVK, kAudR: auditor, kAudS: auditor,
  }));
  const { inputs } = buildWithdrawWitness({ keys: alice.keys, v: 10n, r: 0n, amount: 5n, kAudS: auditor });
  await assert.rejects(run('withdraw', { ...inputs, a: '0x' + (11).toString(16).padStart(64, '0') }));
});
