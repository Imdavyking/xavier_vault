// Creates the two 3-of-5 threshold keys. Only age recipients (public keys) are needed:
//   age-keygen -o identity-admin.txt     (keep both identity files out of the repository)
//   age-keygen -o identity-agents.txt
//   AGE_ADMIN_RECIPIENT=age1... AGE_AGENTS_RECIPIENT=age1... npm run frost:keygen
import { root } from './config.ts';
import { GROUPS, writeThresholdKeys } from './frost.ts';

function recipient(name: string) {
  const value = process.env[name]?.trim();
  if (!value?.startsWith('age1')) throw new Error(`Set ${name} to an age public key (age1...).`);
  return value;
}
const publicKeys = await writeThresholdKeys(root, {
  admin: recipient('AGE_ADMIN_RECIPIENT'),
  agents: recipient('AGE_AGENTS_RECIPIENT'),
});
for (const g of GROUPS) console.log(`threshold-${g}.json: ${Buffer.from(publicKeys[g]).toString('hex')}`);
