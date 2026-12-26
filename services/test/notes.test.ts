import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { cidFor } from '../src/notes.ts';

test('derives the raw IPFS address from the sealed hash', () => {
  const hex = createHash('sha256').update('hello\n').digest('hex');
  assert.equal(cidFor(hex), 'bafkreicysg23kiwv34eg2d7qweipxwosdo2py4ldv42nbauguluen5v6am');
});
