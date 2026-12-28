// Creates the admin's 3-of-5 threshold key. Only the age recipient (public) is needed:
//   age-keygen -o identity.txt      (keep identity.txt out of the repository)
//   AGE_RECIPIENT=age1... npm run frost:keygen
import { root } from './config.ts';
import { writeThresholdKey } from './frost.ts';

const recipient = process.env.AGE_RECIPIENT?.trim();
if (!recipient?.startsWith('age1')) throw new Error('Set AGE_RECIPIENT to an age public key (age1...).');
const publicKey = await writeThresholdKey(root, recipient);
console.log(`Wrote threshold.json and threshold-shares.age. Group public key: ${Buffer.from(publicKey).toString('hex')}`);
