// Narration: one clip per scene, spoken by edge-tts (free, no key). VOICE=off records without it.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

export const NARRATION: Record<string, string> = {
  'Xavier': 'This is Xavier, a delta neutral funding vault on Stellar testnet. You deposit USDC, it holds spot and shorts the same amount, and it collects the funding.',
  'Passkey wallet': 'The wallet is a passkey. There is no seed phrase and no gas. We create it, sign out, and sign back in. This recording uses a virtual authenticator in place of a phone or security key.',
  'Bring USDC from Arbitrum Sepolia': 'Funds can start on another chain. Circle C C T P burns USDC on Arbitrum and mints native USDC on Stellar, straight to the passkey wallet.',
  'Deposit': 'A deposit puts USDC in and gives vault shares back, approved with the passkey.',
  'AI agent': 'You can also just ask. The agent answers questions about the vault and its last trades, and proposes deposits and withdrawals. It cannot sign. Nothing moves until you confirm with your passkey.',
  'Private xvUSD': 'Shares can be made private. Zero knowledge proofs built in the browser hide the balance and the amount sent. Here we send privately to a second wallet.',
  'Agent pays per request': 'Other AI agents can buy the vault report. They pay per request over x four oh two, and the fee goes to depositors.',
  'MCP server': 'An M C P server lets any AI assistant read the vault and prepare transactions, without ever signing one.',
  'Withdraw': 'Withdrawing burns the shares and returns USDC. If positions are open, your share of them is unwound first.',
  'Send': 'USDC can be sent from the passkey wallet to any Stellar address.',
  'Every decision is on chain': 'Every agent decision, including vetoes, is sealed on chain by its hash. Thanks for watching.',
};

export interface Clip { file: string; seconds: number }

/** Spoken before recording, so each scene knows how long to stay on screen. */
export function speak(dir: string): Map<string, Clip> {
  const clips = new Map<string, Clip>();
  if (process.env.VOICE === 'off') return clips;
  mkdirSync(dir, { recursive: true });
  Object.entries(NARRATION).forEach(([scene, text], i) => {
    const file = `${dir}/${i}.mp3`;
    for (let attempt = 1; ; attempt++) {
      try {
        execFileSync('edge-tts', ['--voice', process.env.VOICE || 'en-US-AndrewNeural', '--rate=-5%', '--text', text, '--write-media', file], { stdio: 'pipe' });
        break;
      } catch (error) {
        if (attempt === 4) throw new Error(`edge-tts failed for "${scene}": ${(error as Error).message}`);
      }
    }
    const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }));
    clips.set(scene, { file, seconds });
  });
  return clips;
}
