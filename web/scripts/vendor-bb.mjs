// bb.js finds its worker and wasm files relative to its own URL, so it is served
// as is instead of being bundled.
import { cpSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const from = fileURLToPath(new URL('../node_modules/@aztec/bb.js/dest/browser/', import.meta.url));
const to = fileURLToPath(new URL('../public/vendor/bb/', import.meta.url));
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });
