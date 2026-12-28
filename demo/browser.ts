// What a headless browser lacks: a passkey device, an EVM wallet, and on-screen captions.
import type { BrowserContext, Page } from 'playwright';
import { createPublicClient, createWalletClient, http } from 'viem';
import type { PrivateKeyAccount } from 'viem/accounts';
import { arbitrumSepolia } from 'viem/chains';

/**
 * Chrome's virtual authenticator. The app's real WebAuthn code runs against it, including
 * PRF, which the private balance derives its keys from. It approves every prompt itself.
 */
export async function virtualPasskey(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true,
      hasUserVerification: true, isUserVerified: true, hasPrf: true, automaticPresenceSimulation: true,
    },
  });
  // The virtual device only gives a credential PRF if it was asked for at creation, and the
  // wallet library does not ask. Passed as text, for the same reason as the wallet below.
  await page.addInitScript({ content: `{
    const create = navigator.credentials.create.bind(navigator.credentials);
    navigator.credentials.create = (options) => create(options?.publicKey
      ? { ...options, publicKey: { ...options.publicKey, extensions: { ...options.publicKey.extensions, prf: {} } } }
      : options);
  }` });
}

/** An injected EIP-1193 wallet on Arbitrum Sepolia that signs in this process; the key never enters the page. */
export async function evmWallet(context: BrowserContext, account: PrivateKeyAccount) {
  const reader = createPublicClient({ chain: arbitrumSepolia, transport: http() });
  const signer = createWalletClient({ account, chain: arbitrumSepolia, transport: http() });
  await context.exposeFunction('__evm', async (method: string, params: any[] = []) => {
    switch (method) {
      case 'eth_requestAccounts':
      case 'eth_accounts':
        return [account.address];
      case 'eth_chainId':
        return `0x${arbitrumSepolia.id.toString(16)}`;
      case 'wallet_switchEthereumChain':
      case 'wallet_addEthereumChain':
        return null;
      case 'eth_sendTransaction': {
        const tx = params[0];
        const big = (v?: string) => (v ? BigInt(v) : undefined);
        return signer.sendTransaction({
          to: tx.to, data: tx.data, value: big(tx.value), gas: big(tx.gas),
          maxFeePerGas: big(tx.maxFeePerGas), maxPriorityFeePerGas: big(tx.maxPriorityFeePerGas),
        });
      }
      default:
        return reader.request({ method, params } as any);
    }
  });
  // Passed as text: tsx adds a `__name` helper to functions, which the page does not have.
  await context.addInitScript({ content: `window.ethereum = {
    request: ({ method, params }) => window.__evm(method, params),
    on() {},
    removeListener() {},
  };` });
}

/** A banner saying what is happening, so the video needs no narration. */
export async function caption(page: Page, title: string, detail = '') {
  await page.evaluate(([title, detail]) => {
    let box = document.getElementById('demo-caption');
    if (!box) {
      box = document.body.appendChild(document.createElement('div'));
      box.id = 'demo-caption';
      box.style.cssText = 'position:fixed;left:24px;bottom:24px;z-index:99999;max-width:560px;background:#0f2438;color:#fff;'
        + 'padding:14px 18px;border-radius:12px;font:600 18px/1.35 system-ui,sans-serif;pointer-events:none;box-shadow:0 8px 30px #0006';
    }
    box.textContent = title!;
    if (detail) {
      const small = box.appendChild(document.createElement('div'));
      small.textContent = detail;
      small.style.cssText = 'font-weight:400;font-size:15px;opacity:.85;margin-top:4px';
    }
  }, [title, detail]);
}

/** Shows real program output as a terminal screen. */
export async function terminal(page: Page, command: string, output: string) {
  // Leaves the app's address behind, so the next scene knows it has to load the app again.
  await page.goto('about:blank');
  await page.setContent('<body style="margin:0;background:#0d1117;color:#e6edf3;font:16px/1.5 DejaVu Sans Mono,monospace;'
    + 'padding:32px"><pre id="t" style="white-space:pre-wrap;word-break:break-all"></pre></body>');
  const lines = [`$ ${command}`, ...output.split('\n').slice(0, 24)];
  for (let i = 1; i <= lines.length; i++) {
    await page.evaluate((text) => { document.getElementById('t')!.textContent = text; }, lines.slice(0, i).join('\n'));
    await page.waitForTimeout(120);
  }
}
