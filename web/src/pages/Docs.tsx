import { useEffect, type ReactNode } from 'react';
import { SiteFooter, SiteHeader } from '../components/Site.tsx';

const P = ({ children }: { children: ReactNode }) => <p className="mt-3">{children}</p>;
const List = ({ items }: { items: ReactNode[] }) => (
  <ul className="mt-3 list-disc space-y-1.5 pl-5">{items.map((item, i) => <li key={i}>{item}</li>)}</ul>
);
const Code = ({ children }: { children: string }) => (
  <pre className="mt-3 overflow-x-auto rounded-lg bg-ink p-4 text-sm text-white"><code>{children}</code></pre>
);

const SECTIONS: { id: string; title: string; body: ReactNode }[] = [
  {
    id: 'start', title: 'Start here',
    body: (
      <>
        <P>Xavier is a vault. You put USDC in and get xvUSD, which stands for your share of everything the vault holds. It runs on Stellar testnet, so the money is test money.</P>
        <P>You need a browser that supports passkeys. To bring USDC from another chain you also need an EVM or Solana wallet in the same browser.</P>
      </>
    ),
  },
  {
    id: 'deposit', title: 'Deposit',
    body: (
      <>
        <List items={[
          <>Open <a className="underline" href="/app">the app</a> and choose <strong>Create passkey wallet</strong>. Next time, choose <strong>Sign in</strong>.</>,
          <>Bring USDC to your wallet (see the next section).</>,
          <>Type an amount of at least 1 USDC, check what you will receive, and choose <strong>Deposit with passkey</strong>.</>,
        ]} />
        <P>New money sits as dollars until the agents hedge it. The testnet markets are small, so keep total deposits under about 20 USDC.</P>
      </>
    ),
  },
  {
    id: 'bridge', title: 'Bring USDC from another chain',
    body: (
      <>
        <P>Xavier uses Circle’s CCTP, which removes USDC on one chain and issues the same amount on Stellar.</P>
        <List items={[
          <>Get test USDC from <a className="underline" href="https://faucet.circle.com" target="_blank" rel="noreferrer">Circle’s faucet</a> on Solana Devnet, Base Sepolia, Ethereum Sepolia or Arbitrum Sepolia, plus a little test ETH or devnet SOL for gas.</>,
          <>In the app, sign in, pick the chain, enter an amount and approve the requests in your wallet. Solana asks once. On a phone, open the site inside your wallet’s browser.</>,
          <>Wait for Circle to confirm. This can take from seconds to many minutes. If you reload, the app picks the transfer up again.</>,
        ]} />
        <P>The app brings USDC to Stellar. It does not send it back to another chain.</P>
      </>
    ),
  },
  {
    id: 'withdraw', title: 'Withdraw',
    body: <P>Switch to <strong>Withdraw</strong>, enter an amount of xvUSD and confirm with your passkey. The vault closes your share of every position and pays you USDC in the same transaction. You may receive slightly less than the quoted value because closing has trading costs. The app cancels the withdrawal if it would be more than 1% short.</P>,
  },
  {
    id: 'earn', title: 'Where the return comes from',
    body: (
      <>
        <P>A perpetual market is a place to bet on a price with borrowed money. When more of those bets are long than short, longs pay shorts a fee called funding.</P>
        <P>Xavier holds an asset and shorts the same amount. The price can go anywhere and the two sides cancel, leaving the funding.</P>
        <List items={[
          'It opens or adds to a position only when funding is at least 5% a year.',
          'It closes when funding drops below zero.',
          'It keeps 5% in dollars and puts up about a third of each short as margin.',
          'Weights are 40% gold, 30% S&P 500 and 30% Apple.',
        ]} />
      </>
    ),
  },
  {
    id: 'safety', title: 'Who can do what',
    body: (
      <List items={[
        <><strong>Strategist:</strong> asks the vault to bring a market to the size the rules call for.</>,
        <><strong>Sentinel:</strong> approves or vetoes trades that add risk, and can pause the vault.</>,
        <><strong>Anyone:</strong> can ask the vault to protect a short whose margin has thinned.</>,
        <><strong>Admin:</strong> can change the rules, add markets and unpause. This is a single key today.</>,
      ]} />
    ),
  },
  {
    id: 'risks', title: 'Risks',
    body: (
      <List items={[
        'Funding can turn negative and the vault can lose money.',
        'The contracts are unaudited.',
        'Stock prices have one publisher, run by this project. A false price could be used to take value from the vault.',
        'When a stock exchange is closed, its last price is published again and treated as current.',
        'If the gold oracle stops for more than 30 minutes, actions that need a price fail, withdrawals included.',
        'The perpetual market is our own testnet market. If its pool runs short, positions cannot close.',
        'Testnet traders paying funding are seeded by us, so the rate does not show real demand.',
      ]} />
    ),
  },
  {
    id: 'agents', title: 'For agents and developers',
    body: (
      <>
        <P><strong>Pay per request with x402.</strong> A report costs 0.01 USDC and an answer 0.05 USDC. Fees go into the vault.</P>
        <Code>{'GET /api/x402/report\nGET /api/x402/ask?q=your+question'}</Code>
        <P><strong>Connect an AI assistant with MCP.</strong> It can read the vault and prepare deposits or withdrawals. It cannot sign or send them.</P>
        <Code>{'{\n  "mcpServers": {\n    "xavier": { "command": "npm", "args": ["run", "--silent", "mcp", "--prefix", "/path/to/xavier/services"] }\n  }\n}'}</Code>
      </>
    ),
  },
  {
    id: 'help', title: 'If something goes wrong',
    body: (
      <List items={[
        <><strong>“No wallet found for that passkey”:</strong> create a wallet on this device, or use the device where you made it.</>,
        <><strong>A transfer stays waiting:</strong> leave the page open. Your transfer is saved in this browser and the app keeps checking.</>,
        <><strong>Deposits are paused:</strong> the Sentinel or admin has stopped new money. Withdrawals still work.</>,
        <><strong>Nothing is being hedged:</strong> funding may be too low, or the Sentinel may have vetoed. The decision list in the app says which.</>,
      ]} />
    ),
  },
];

export function Docs() {
  // Sections render after the browser has tried to follow a #link, so follow it now.
  useEffect(() => document.getElementById(location.hash.slice(1))?.scrollIntoView(), []);
  return (
    <>
      <SiteHeader />
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label="Documentation" className="self-start lg:sticky lg:top-20">
          <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm lg:flex-col">
            {SECTIONS.map((s) => <li key={s.id}><a className="text-soft underline-offset-4 hover:text-ink hover:underline" href={`#${s.id}`}>{s.title}</a></li>)}
          </ul>
        </nav>
        <main className="min-w-0 max-w-2xl">
          <h1 className="text-4xl font-bold">How Xavier works</h1>
          {SECTIONS.map((s) => (
            <section key={s.id} id={s.id} className="scroll-mt-20 border-b border-line py-8">
              <h2 className="text-2xl font-bold">{s.title}</h2>
              {s.body}
            </section>
          ))}
        </main>
      </div>
      <SiteFooter />
    </>
  );
}
