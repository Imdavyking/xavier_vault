// The decoding in the partial-close simulation, checked against hand-built XDR.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Address, nativeToScVal, StrKey, xdr } from '@stellar/stellar-sdk';
import { counterFrom, transfers, units } from '../src/simulate-partial-close.ts';

const contractId = (byte: number) => StrKey.encodeContract(Buffer.alloc(32, byte));
const token = contractId(1);
const trader = contractId(2);
const market = contractId(3);
const sym = (s: string) => xdr.ScVal.scvSymbol(s);

test('formats 7-decimal units, including negatives', () => {
  assert.equal(units(99_850_000n), '9.9850000');
  assert.equal(units(-1n), '-0.0000001');
});

test('reads the position counter from instance storage', () => {
  const instance = new xdr.ScContractInstance({
    executable: xdr.ContractExecutable.contractExecutableStellarAsset(),
    storage: [new xdr.ScMapEntry({ key: xdr.ScVal.scvVec([sym('PositionCounter')]), val: xdr.ScVal.scvU64(22_800n) })],
  });
  assert.equal(counterFrom(instance), 22_800n);
});

test('picks out transfers of one token from diagnostic events', () => {
  const event = (id: string, name: string) => xdr.DiagnosticEvent.fromXdr(new xdr.DiagnosticEvent({
    inSuccessfulContractCall: true,
    event: new xdr.ContractEvent({
      ext: xdr.ExtensionPoint.v0(),
      contractId: new xdr.ContractId(StrKey.decodeContract(id)),
      type: xdr.ContractEventType.contract,
      body: xdr.ContractEventBody.v0(new xdr.ContractEventV0({
        topics: [sym(name), Address.fromString(market).toScVal(), Address.fromString(trader).toScVal()],
        data: nativeToScVal(5n, { type: 'i128' }),
      })),
    }),
  }).toXdr('base64'), 'base64');
  assert.deepEqual(
    transfers([event(token, 'transfer'), event(token, 'mint'), event(market, 'transfer')], token),
    [{ from: market, to: trader, amount: 5n }],
  );
});
