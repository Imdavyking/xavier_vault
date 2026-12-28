// Drives the real app on testnet and records it: npm run record
//   DEMO_URL        the site to record (default: the live site)
//   BRIDGE_USDC     USDC brought over CCTP (default 3)
//   MASTER_SECRET   derives the two funded demo wallets (see wallets.ts)
import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { chromium, type Locator, type Page } from 'playwright';
import { caption, evmWallet, terminal, virtualPasskey } from './browser.ts';
import { encode, fit, outputTime, type Span, type Voice } from './video.ts';
import { speak } from './voice.ts';
import { deployments, preflight, wallets } from './wallets.ts';

const BASE = (process.env.DEMO_URL || 'https://xavier-rorf.onrender.com').replace(/\/+$/, '').replace(/\/app$/, '');
const BRIDGE = process.env.BRIDGE_USDC || '3';
const OUT = fileURLToPath(new URL('./out/', import.meta.url));
const services = fileURLToPath(new URL('../services/', import.meta.url));
const MINUTE = 60_000;
// Deposit uses 1.5 USDC and the AI agent another 1.
if (Number(BRIDGE) < 2.5) throw new Error('BRIDGE_USDC must be at least 2.5.');

await preflight(Number(BRIDGE));
if (process.argv.includes('--preflight')) process.exit(0);
mkdirSync(OUT, { recursive: true });

const narration = speak(`${OUT}voice`);

const { stellar, evm } = wallets();
const size = { width: 1280, height: 720 };
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const context = await browser.newContext({ viewport: size, recordVideo: { dir: OUT, size } });
await evmWallet(context, evm);
const page = await context.newPage();
const began = Date.now();
const now = () => (Date.now() - began) / 1000;
await virtualPasskey(page);
page.setDefaultTimeout(MINUTE);
page.on('dialog', (d) => void d.accept());

const waits: Span[] = [];
let depth = 0;
/** Marks a stretch of waiting, which the video plays fast. Nested waits count once. */
async function waiting<T>(work: () => Promise<T>): Promise<T> {
  const start = now();
  depth++;
  try {
    return await work();
  } finally {
    if (--depth === 0) waits.push([start, now()]);
  }
}

const card = (p: Page, title: string) => p.locator('section', { has: p.getByRole('heading', { name: title, exact: true }) });
const money = () => page.locator('section', { has: page.getByRole('tablist') });
const pause = (ms = 2000) => page.waitForTimeout(ms);

async function show(target: Locator) {
  await target.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  await pause(900);
}

async function click(target: Locator) {
  await show(target);
  await target.click();
}

async function type(target: Locator, text: string) {
  await show(target);
  await target.fill('');
  await target.pressSequentially(text, { delay: 60 });
}

/** The app reports every wallet action in a toast; this fails on an error one. */
async function confirmed(p: Page, expected: string, timeout = 4 * MINUTE) {
  const toast = p.locator('div[role=status].fixed');
  await waiting(() => toast.waitFor({ timeout }));
  const text = await toast.innerText();
  if (!text.includes(expected)) throw new Error(`expected "${expected}", the app said: ${text}`);
  await p.waitForTimeout(2500);
  await toast.getByRole('button', { name: 'Close' }).click();
}

const results: { name: string; ok: boolean; note: string }[] = [];
const voices: Voice[] = [];
/** One feature. A failure is reported and the recording carries on to the next. */
async function scene(name: string, detail: string, run: () => Promise<void>) {
  console.log(`\n== ${name}`);
  const start = now();
  const clip = narration.get(name);
  try {
    if (page.url().startsWith(BASE)) await caption(page, name, detail);
    await run();
    if (clip) {
      // Stay on screen until the voice has finished, so scenes never talk over each other.
      const left = clip.seconds + 0.6 - (outputTime(now(), waits) - outputTime(start, waits));
      if (left > 0) await pause(left * 1000);
      voices.push({ file: clip.file, at: start });
    }
    results.push({ name, ok: true, note: '' });
  } catch (error) {
    const note = (error as Error).message.split('\n')[0]!.slice(0, 300);
    console.error(`FAILED ${name}: ${(error as Error).message}`);
    results.push({ name, ok: false, note });
    await page.screenshot({ path: `${OUT}failed-${results.length}.png` }).catch(() => {});
    await caption(page, `${name}: failed`, note).catch(() => {});
    await pause(3000);
  }
}

async function openApp(name: string, detail: string) {
  if (!page.url().startsWith(`${BASE}/app`)) await page.goto(`${BASE}/app`);
  await page.getByRole('heading', { name: 'Your vault' }).waitFor();
  await caption(page, name, detail);
}

let wallet = '';

await scene('Xavier', 'A delta-neutral funding vault on Stellar testnet', async () => {
  await page.goto(BASE);
  await caption(page, 'Xavier', 'A delta-neutral funding vault on Stellar testnet');
  await pause(3000);
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 500);
    await pause(900);
  }
});

await scene('Passkey wallet', 'Created in the browser with WebAuthn. No seed phrase, no gas. (Virtual authenticator in this recording.)', async () => {
  await openApp('Passkey wallet', 'Created in the browser with WebAuthn. No seed phrase, no gas. (Virtual authenticator in this recording.)');
  await pause();
  await click(page.getByRole('button', { name: 'Create passkey wallet' }));
  await confirmed(page, 'Wallet created.');
  await caption(page, 'Sign out, then sign back in with the same passkey');
  await click(page.getByRole('button', { name: 'Sign out' }));
  await confirmed(page, 'Signed out.');
  await click(page.getByRole('button', { name: 'Sign in', exact: true }));
  await confirmed(page, 'Signed in.');
  // The button shows a shortened address; copying gives the whole one.
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  await page.getByTitle('Copy wallet address').first().click();
  wallet = await page.evaluate(() => navigator.clipboard.readText());
});

await scene('Bring USDC from Arbitrum Sepolia', 'Circle CCTP: burn on Arbitrum, mint native USDC on Stellar', async () => {
  const bridge = card(page, 'Bring USDC from another chain');
  await click(bridge.getByRole('button', { name: 'Connect EVM wallet to see balances' }));
  // The form starts on Base Sepolia (domain 6); domain 3 is Arbitrum Sepolia.
  await bridge.getByLabel('Source chain').selectOption('3');
  await pause(3000);
  await type(bridge.getByLabel('USDC amount'), BRIDGE);
  await click(bridge.getByRole('button', { name: 'Send to Stellar' }));
  // The form shows the burn's hash once your wallet has sent it; without one, say why and stop.
  const burn = bridge.getByText('Source transaction:');
  await waiting(() => burn.waitFor({ timeout: 3 * MINUTE })).catch(async () => {
    throw new Error(`the burn was not sent. The app said: ${await bridge.getByRole('status').innerText().catch(() => 'nothing')}`);
  });
  console.log(await burn.innerText());
  const beat = setInterval(() => {
    void bridge.getByRole('status').innerText().then((note) => console.log(`  still waiting: ${note}`), () => {});
  }, MINUTE);
  try {
    await waiting(() => bridge.getByText('Your USDC arrived on Stellar').waitFor({ timeout: 40 * MINUTE }));
  } finally {
    clearInterval(beat);
  }
  await show(bridge.getByText('Your USDC arrived on Stellar'));
  await pause(3000);
});

await scene('Deposit', 'USDC in, xvUSD shares out, signed with the passkey', async () => {
  await type(page.locator('#amount'), '1.5');
  await click(money().getByRole('button', { name: 'Deposit with passkey' }));
  await confirmed(page, 'Deposit confirmed.');
});

await scene('AI agent', 'Ask questions, deposit and withdraw in plain English. Only your passkey can sign.', async () => {
  const chat = card(page, 'Ask Xavier');
  const send = async (text: string) => {
    await type(chat.getByLabel('Your question'), text);
    await click(chat.getByRole('button', { name: 'Ask', exact: true }));
  };
  // Every finished reply has its own Reply button. The input clears while the agent is
  // still writing, so wait for a new one and then for the text to stop growing.
  const answered = async (before: number) => {
    await waiting(async () => {
      await chat.getByRole('button', { name: 'Reply' }).nth(before).waitFor({ timeout: 2 * MINUTE });
      let last = '';
      for (let text = await chat.innerText(); text !== last; text = await chat.innerText()) {
        last = text;
        await page.waitForTimeout(2500);
      }
    });
    await pause(4000);
  };
  const ask = async (question: string) => {
    const before = await chat.getByRole('button', { name: 'Reply' }).count();
    await send(question);
    await answered(before);
  };
  const act = async (request: string) => {
    await send(request);
    const confirm = chat.getByRole('button', { name: 'Confirm', exact: true });
    await waiting(() => confirm.waitFor({ timeout: 2 * MINUTE }));
    await show(confirm);
    await pause(2500);
    const before = await chat.getByRole('button', { name: 'Reply' }).count();
    await confirm.click();
    await confirmed(page, 'Done.');
    await show(chat);
    await answered(before);
  };
  try {
    await ask('How is the vault doing?');
    await ask('Why did the vault last trade?');
    await act('Deposit 1 USDC');
    // Part of the shares only: the Withdraw form takes out the rest later.
    await act('Withdraw 0.5 xvUSD');
  } catch (error) {
    console.log(`What the chat showed:\n${await chat.innerText().catch(() => 'nothing')}`);
    throw error;
  }
});

await scene('Private xvUSD', 'Zero-knowledge proofs in the browser hide balances and send amounts', async () => {
  // A second wallet to receive, set up off camera.
  const other = await browser.newContext({ viewport: size });
  try {
    const friend = await other.newPage();
    await virtualPasskey(friend);
    await friend.goto(`${BASE}/app`);
    await friend.getByRole('button', { name: 'Create passkey wallet' }).click();
    await waiting(() => confirmed(friend, 'Wallet created.'));
    await other.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
    await friend.getByTitle('Copy wallet address').first().click();
    const recipient = await friend.evaluate(() => navigator.clipboard.readText());
    const theirs = card(friend, 'Send to another address');
    const turnOn = async (p: Page, box: Locator) => {
      await box.getByLabel('Asset').selectOption('xvUSD');
      await box.getByRole('switch').check();
      await box.getByRole('button', { name: 'Unlock private xvUSD with passkey' }).click();
      await confirmed(p, 'Private balance unlocked.');
      await box.getByRole('button', { name: 'Turn on private xvUSD' }).click();
      await confirmed(p, 'Private xvUSD is on.', 8 * MINUTE);
    };
    await waiting(() => turnOn(friend, theirs));

    const mine = card(page, 'Send to another address');
    await show(mine);
    await turnOn(page, mine);
    const amount = mine.getByLabel('Amount', { exact: true });
    await type(amount, '0.5');
    await click(mine.getByRole('button', { name: 'Move to private' }));
    await confirmed(page, 'Moved to private.', 8 * MINUTE);
    await type(amount, '0.2');
    await type(mine.getByLabel('Recipient'), recipient);
    await click(mine.getByRole('button', { name: 'Send xvUSD privately' }));
    await confirmed(page, 'xvUSD sent privately.', 8 * MINUTE);
    await type(amount, '0.3');
    await click(mine.getByRole('button', { name: 'Move to public' }));
    await confirmed(page, 'Moved to public.', 8 * MINUTE);
  } finally {
    await other.close();
  }
});

await scene('Agent pays per request', 'x402: an AI agent buys the vault report with its own USDC', async () => {
  const { stdout } = await promisify(execFile)('npm', ['run', '--silent', 'agent'], {
    cwd: services, timeout: 3 * MINUTE, env: { ...process.env, WEB_URL: BASE, AGENT_SECRET: stellar.secret() },
  });
  if (!stdout.startsWith('200')) throw new Error(`the agent was not served: ${stdout.slice(0, 200)}`);
  const paid = stdout.match(/paid in transaction \S+/)?.[0];
  if (!paid) throw new Error('the report came back without a payment receipt');
  await terminal(page, 'npm run agent', `${paid}\n\n${stdout.slice(0, 1400)}`);
  await caption(page, 'Agent pays per request', 'x402: the fee goes to the vault, so depositors earn it');
  await pause(6000);
});

await scene('MCP server', 'Any AI assistant can read the vault through MCP tools', async () => {
  const client = new Client({ name: 'demo', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: 'npx', args: ['tsx', 'src/mcp.ts'], cwd: services, env: process.env as Record<string, string>,
  }));
  try {
    const { tools } = await client.listTools();
    const vault = await client.callTool({ name: 'get_vault', arguments: {} });
    if (vault.isError) throw new Error(JSON.stringify(vault.content));
    await terminal(page, 'mcp: tools/list, tools/call get_vault',
      `${tools.map((t) => t.name).join(', ')}\n\n${(vault.content as { text: string }[])[0]!.text}`);
    await caption(page, 'MCP server', 'Tools an AI assistant can call. It can prepare a transaction, never sign one.');
    await pause(5000);
  } finally {
    await client.close();
  }
});

await scene('Withdraw', 'Burn xvUSD, get USDC back. Open positions are unwound if needed.', async () => {
  await openApp('Withdraw', 'Burn xvUSD, get USDC back. Open positions are unwound if needed.');
  await click(money().getByRole('tab', { name: 'Withdraw' }));
  await click(money().getByRole('button', { name: /^Use all/ }));
  await pause();
  await click(money().getByRole('button', { name: /^Withdraw( early)? with passkey$/ }));
  await confirmed(page, 'Withdrawal confirmed.');
});

await scene('Send', 'USDC from the passkey wallet to any Stellar address', async () => {
  const send = card(page, 'Send to another address');
  await show(send);
  const hide = send.getByRole('switch');
  if (await hide.isVisible()) await hide.uncheck();
  await send.getByLabel('Asset').selectOption('USDC');
  // Back to the demo account, so test funds are reused.
  await type(send.getByLabel('Recipient'), stellar.publicKey());
  await click(send.getByRole('button', { name: /^Use all/ }));
  await click(send.getByRole('button', { name: 'Send USDC with passkey' }));
  await confirmed(page, 'USDC sent.');
});

await scene('Every decision is on chain', 'The agents’ trades and vetoes, sealed by hash', async () => {
  await page.mouse.wheel(0, -5000);
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 350);
    await pause(1200);
  }
  await page.goto(`${BASE}/docs`);
  await caption(page, 'Docs', `Vault contract ${deployments.vault}`);
  await pause(4000);
});

const video = page.video()!;
await context.close();
const raw = await video.path();
await browser.close();
encode(raw, `${OUT}xavier-demo.mp4`, waits, voices);
fit(`${OUT}xavier-demo.mp4`);

const table = [
  `Recorded from ${BASE}${wallet ? `, passkey wallet \`${wallet}\`` : ''}.`, '',
  '| Feature | Result |', '| --- | --- |',
  ...results.map((r) => `| ${r.name} | ${r.ok ? 'passed' : `FAILED: ${r.note.replace(/\|/g, '/')}`} |`),
].join('\n');
writeFileSync(`${OUT}results.md`, `${table}\n`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`);
console.log(`\n${table}\n\nwrote ${OUT}xavier-demo.mp4`);
if (results.some((r) => !r.ok)) process.exitCode = 1;
