import { short } from "../format.ts";
import { Button } from "./ui.tsx";
import { WalletMenu, type Holdings } from "./WalletMenu.tsx";

export function Header({
  address,
  ready,
  busy,
  balances,
  onSignIn,
  onCreate,
  onSignOut,
}: {
  address: string | null;
  ready: boolean;
  busy: string;
  balances?: Holdings;
  onSignIn: () => void;
  onCreate: () => void;
  onSignOut: () => void;
}) {
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <a href="/" className="font-display text-2xl font-bold">
            Xavier
          </a>
          <span className="rounded-full border border-line px-2.5 py-0.5 text-xs text-soft">
            Testnet
          </span>
          <a
            className="text-sm font-semibold text-soft hover:text-ink"
            href="/docs"
          >
            Docs
          </a>
        </div>
        {address ? (
          <div className="flex items-center gap-2">
            <WalletMenu holdings={balances} />
            <button
              className="rounded-lg bg-paper px-3 py-2 text-sm"
              title="Copy wallet address"
              onClick={() => void navigator.clipboard.writeText(address)}
            >
              {short(address)}
            </button>
            <Button variant="outline" disabled={!!busy} onClick={onSignOut}>
              Sign out
            </Button>
          </div>
        ) : (
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={!ready || !!busy}
              onClick={onSignIn}
            >
              Sign in
            </Button>
            <Button disabled={!ready || !!busy} onClick={onCreate}>
              {busy === "new" ? "Creating wallet" : "Create passkey wallet"}
            </Button>
          </div>
        )}
      </div>
    </header>
  );
}
