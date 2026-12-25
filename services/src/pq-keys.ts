// Prints a fresh ML-DSA seed for each role. Store them as secrets; do not commit them.
import { randomBytes } from 'node:crypto';
import { ROLES, seedVar } from './pq.ts';

for (const role of ROLES) console.log(`${seedVar(role)}=${randomBytes(32).toString('hex')}`);
