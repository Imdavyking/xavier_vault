import { useEffect, useRef, useState } from "react";
import { Skeleton } from "./ui.tsx";

export interface Holdings {
  xlm: number;
  usdc: number;
  xvUsd: number;
}

const money = (n: number) =>
  n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 7,
  });

const ROWS = [
  {
    code: "XLM",
    name: "Stellar Lumens",
    mark: "X",
    tone: "bg-ink text-white",
    key: "xlm" as const,
  },
  {
    code: "USDC",
    name: "USD Coin",
    mark: "$",
    tone: "bg-held text-white",
    key: "usdc" as const,
  },
  {
    code: "xvUSD",
    name: "Vault shares",
    mark: "x",
    tone: "bg-short text-white",
    key: "xvUsd" as const,
  },
];

/** A header dropdown listing the wallet's XLM and USDC. */
export function WalletMenu({ holdings }: { holdings?: Holdings }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent) {
        if (event.key === "Escape") setOpen(false);
      } else if (!root.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  // On phones the panel is positioned against the sticky header and spans the
  // screen; from `sm` up it hangs from the button.
  return (
    <div ref={root} className="sm:relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-10 items-center gap-2 rounded-lg border border-line bg-white px-3 text-sm font-semibold transition-colors hover:border-ink"
      >
        Balances
        <svg
          aria-hidden
          viewBox="0 0 12 12"
          className={`size-3 text-soft transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
        >
          <path
            d="M2 4l4 4 4-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {open && (
        <div className="absolute inset-x-4 top-full z-20 mt-2 max-h-[70vh] overflow-y-auto sm:inset-x-auto sm:right-0 sm:w-72 rounded-2xl border border-line bg-white shadow-[0_18px_40px_-12px_rgba(15,36,56,0.25)]">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="text-xs font-semibold tracking-wide text-soft uppercase">
              Your balances
            </p>
            <span className="rounded-full bg-paper px-2 py-0.5 text-[11px] font-medium text-soft">
              Testnet
            </span>
          </div>
          <ul className="divide-y divide-line">
            {ROWS.map((row) => {
              const value = holdings?.[row.key];
              return (
                <li
                  key={row.code}
                  className="flex items-center gap-3 px-4 py-3.5"
                >
                  <span
                    className={`grid size-9 shrink-0 place-items-center rounded-full font-display text-sm font-bold ${row.tone}`}
                    aria-hidden="true"
                  >
                    {row.mark}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{row.code}</p>
                    <p className="truncate text-xs text-soft">{row.name}</p>
                  </div>
                  {value === undefined ? (
                    <Skeleton className="h-6 w-20" />
                  ) : (
                    <p
                      className="font-display text-lg font-bold tracking-tight"
                      aria-label={`${value} ${row.code}`}
                    >
                      {money(value)}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="border-t border-line bg-paper/60 px-4 py-2.5 text-xs text-soft">
            Refreshes every 10 seconds.
          </p>
        </div>
      )}
    </div>
  );
}
