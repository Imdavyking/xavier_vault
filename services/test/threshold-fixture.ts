// Signatures made by the real signing code, for the threshold account tests.
//   npx tsx test/threshold-fixture.ts
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { Address, Keypair, StrKey, xdr } from '@stellar/stellar-sdk';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { generate, thresholdSign } from '../src/frost.ts';
import { pqKeys, signAuth, type HybridSigner } from '../src/pq.ts';

const passphrase = 'Test SDF Network ; September 2015';
const sha = (s: string) => createHash('sha256').update(s).digest();
const key = Keypair.fromRawEd25519Seed(sha('fixture-ed25519'));
const pq = pqKeys(sha('fixture-ml-dsa').toString('hex'));
const account = StrKey.encodeContract(sha('fixture-account'));
const target = StrKey.encodeContract(sha('fixture-target'));
// FROST signing is randomized, so these fixtures change on every run.
const group = generate();
const signer: HybridSigner = {
  key, address: account, pqSecret: pq.secretKey, threshold: (p) => thresholdSign(group, p),
};

const out = new URL('../../threshold-account/tests/fixtures/', import.meta.url);
const write = (name: string, value: string) => writeFileSync(new URL(name, out), value);
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

write('ed25519_pk.hex', hex(key.rawPublicKey()));
write('ml_dsa_pk.hex', hex(pq.publicKey));
write('threshold_pk.hex', hex(group.publicKey));
write('account.txt', account);
write('target.txt', target);

const payload = sha('fixture-payload');
const context = new TextEncoder().encode('xavier-pq-v1');
write('payload.hex', hex(payload));
write('ed25519_sig.hex', hex(key.sign(payload)));
write('ml_dsa_sig.hex', hex(ml_dsa65.sign(payload, pq.secretKey, { context })));
write('threshold_sig.hex', hex(thresholdSign(group, payload)));
write('other_group_sig.hex', hex(thresholdSign(generate(), payload)));

/** An authorization for `target.act(account)`, signed exactly as the services sign. */
for (const [name, wrap] of [
  ['auth_v1.hex', xdr.SorobanCredentials.sorobanCredentialsAddress],
  ['auth_v2.hex', xdr.SorobanCredentials.sorobanCredentialsAddressV2],
] as const) {
  const unsigned = new xdr.SorobanAuthorizationEntry({
    credentials: wrap(new xdr.SorobanAddressCredentials({
      address: new Address(account).toScAddress(),
      nonce: 7n,
      signatureExpirationLedger: 0,
      signature: xdr.ScVal.scvVoid(),
    })),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: new Address(target).toScAddress(),
          functionName: 'act',
          args: [new Address(account).toScVal()],
        }),
      ),
      subInvocations: [],
    }),
  });
  const signed = await signAuth(unsigned, signer, 1000, passphrase);
  write(name, hex(signed.toXdr()));
  // The same entry signed with only the two keys derived from MASTER_SECRET.
  const pair = await signAuth(unsigned, { ...signer, threshold: undefined }, 1000, passphrase);
  write(`pair_${name}`, hex(pair.toXdr()));
}
