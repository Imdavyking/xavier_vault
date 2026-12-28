// Creates the two 3-of-5 threshold keys. For each group, set either an age public key:
//   AGE_ADMIN_RECIPIENT, AGE_AGENTS_RECIPIENT    (from age-keygen; keep the identities private)
// or the password that will later open the shares, at least 32 random characters:
//   FROST_ADMIN_AGE_IDENTITY, FROST_AGENTS_AGE_IDENTITY
import { root } from './config.ts';
import { GROUPS, identityVar, writeThresholdKeys, type Group } from './frost.ts';

function target(group: Group) {
  const recipientVar = `AGE_${group.toUpperCase()}_RECIPIENT`;
  const recipient = process.env[recipientVar]?.trim();
  if (recipient) {
    if (!recipient.startsWith('age1')) throw new Error(`${recipientVar} must be an age public key (age1...).`);
    return recipient;
  }
  const password = process.env[identityVar(group)]?.trim();
  if (!password) throw new Error(`Set ${recipientVar} or ${identityVar(group)}.`);
  if (password.startsWith('AGE-SECRET-KEY-')) throw new Error(`Set ${recipientVar} to the public key of that identity.`);
  return password;
}
const publicKeys = await writeThresholdKeys(root, { admin: target('admin'), agents: target('agents') });
for (const g of GROUPS) console.log(`threshold-${g}.json: ${Buffer.from(publicKeys[g]).toString('hex')}`);
