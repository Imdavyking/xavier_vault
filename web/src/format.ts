export const usd = (n: number, digits = 2) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits });
export const amount = (n: number, digits = 4) => n.toLocaleString('en-US', { maximumFractionDigits: digits });
export const short = (a: string) => `${a.slice(0, 5)}…${a.slice(-5)}`;
export const NAMES: Record<string, string> = { BTC: 'Bitcoin', ETH: 'Ethereum', XLM: 'Stellar Lumens', SOL: 'Solana', XAU: 'Gold', SPY: 'S&P 500', AAPL: 'Apple' };
export const explorer = (kind: 'tx' | 'contract', id: string) => `https://stellar.expert/explorer/testnet/${kind}/${id}`;
