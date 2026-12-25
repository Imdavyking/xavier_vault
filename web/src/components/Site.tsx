import type { ReactNode } from 'react';

export function LinkButton({ href, variant = 'solid', children }: { href: string; variant?: 'solid' | 'outline' | 'light'; children: ReactNode }) {
  const look = {
    solid: 'bg-ink text-white hover:bg-ink/90',
    outline: 'border border-line bg-white hover:border-ink',
    light: 'bg-white text-ink hover:bg-paper',
  }[variant];
  return (
    <a href={href} className={`inline-flex min-h-11 items-center justify-center rounded-lg px-5 text-sm font-semibold transition-colors ${look}`}>
      {children}
    </a>
  );
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-white/90 backdrop-blur">
      <nav aria-label="Main" className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <a href="/" className="font-display text-2xl font-bold">Xavier</a>
        <div className="flex items-center gap-4 text-sm font-semibold sm:gap-6">
          <a className="hidden text-soft hover:text-ink sm:inline" href="/#risks">Risks</a>
          <a className="text-soft hover:text-ink" href="/docs">Docs</a>
          <LinkButton href="/app">Open app</LinkButton>
        </div>
      </nav>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-soft sm:flex-row sm:justify-between">
        <p className="max-w-md">
          Xavier runs on Stellar testnet with test funds. It is unaudited. Nothing here is investment advice, and returns are not guaranteed.
        </p>
        <p className="flex gap-5">
          <a className="underline" href="/app">App</a>
          <a className="underline" href="/docs">Docs</a>
          <a className="underline" href="/docs#risks">Risks</a>
        </p>
      </div>
    </footer>
  );
}
