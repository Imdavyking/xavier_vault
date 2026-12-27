import { useEffect, useState } from "react";
import { api, type Config, type Decision, type SentinelCheck, type Vault } from "./api.ts";
import { Ask } from "./components/Ask.tsx";
import { Balance } from "./components/Balance.tsx";
import { Bridge } from "./components/Bridge.tsx";
import { Header } from "./components/Header.tsx";
import { Ledger } from "./components/Ledger.tsx";
import { Send } from "./components/Send.tsx";
import { SentinelDebug } from "./components/SentinelDebug.tsx";
import { Money } from "./components/Money.tsx";
import { TestnetReserve } from "./components/TestnetReserve.tsx";
import { Stats } from "./components/Stats.tsx";
import { copy } from "./clipboard.ts";
import { explorer } from "./format.ts";
import { usePolled } from "./usePolled.ts";
import * as wallet from "./wallet.ts";

interface Status {
  ok: boolean;
  text: string;
  hash?: string;
  brief?: boolean;
}

export function App() {
  const [config, setConfig] = useState<Config>();
  const [address, setAddress] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [status, setStatus] = useState<Status>();
  const vault = usePolled<Vault>("vault");
  const decisions = usePolled<Decision[]>("decisions", 15);
  const sentinelChecks = usePolled<SentinelCheck[]>("debug/sentinel", 10); // TEMPORARY
  const balances = usePolled<{ usdc: number; xlm: number; xvUsd: number }>(
    address ? `balances?address=${address}` : null,
  );

  useEffect(() => {
    api<Config>("config")
      .then(async (c) => {
        setConfig(c);
        setAddress(await wallet.restore(c));
      })
      .catch((e) => setStatus({ ok: false, text: e.message }));
  }, []);

  // A successful copy needs no action, so its toast closes itself.
  useEffect(() => {
    if (!status?.brief) return;
    const id = window.setTimeout(() => setStatus(undefined), 3000);
    return () => clearTimeout(id);
  }, [status]);

  async function copyAddress(value: string) {
    setStatus(
      (await copy(value))
        ? { ok: true, text: "Address copied.", brief: true }
        : { ok: false, text: `Could not copy. Press and hold to copy it: ${value}` },
    );
  }

  /** Runs one wallet action at a time and reports the outcome. */
  async function run(
    label: string,
    done: string,
    action: () => Promise<string | void>,
  ) {
    setBusy(label);
    setStatus(undefined);
    try {
      const hash = await action();
      setStatus({ ok: true, text: done, hash: hash || undefined });
      await Promise.all([
        vault.reload(),
        balances.reload(),
        decisions.reload(),
      ]);
      return true;
    } catch (e) {
      setStatus({ ok: false, text: (e as Error).message });
      return false;
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <Header
        address={address}
        ready={!!config}
        busy={busy}
        balances={balances.data}
        onCopy={() => address && void copyAddress(address)}
        onSignIn={() =>
          void run("in", "Signed in.", async () =>
            setAddress(await wallet.signIn(config!)),
          )
        }
        onCreate={() =>
          void run("new", "Wallet created.", async () =>
            setAddress(await wallet.create(config!)),
          )
        }
        onSignOut={() =>
          void run("out", "Signed out.", async () => {
            await wallet.signOut(config!);
            setAddress(null);
          })
        }
      />

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:py-10">
        <div>
          <h1 className="max-w-2xl text-3xl font-bold tracking-tight text-balance sm:text-5xl">
            Your vault
          </h1>
        </div>

        {vault.error && (
          <p
            role="alert"
            className="rounded-xl border border-alert/40 bg-white p-4 text-sm text-alert"
          >
            Could not load the vault: {vault.error}
          </p>
        )}
        <Stats vault={vault.data} />

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          {/* On phones the deposit box comes first. */}
          <div className="order-2 min-w-0 space-y-6 lg:order-1">
            <Balance vault={vault.data} />
            <Ledger decisions={decisions.data} error={decisions.error} />
            <SentinelDebug checks={sentinelChecks.data} error={sentinelChecks.error} />
          </div>
          <div className="order-1 min-w-0 space-y-6 lg:order-2">
            <Money
              address={address}
              balances={balances.data}
              vault={vault.data}
              busy={busy}
              onSubmit={(mode, value, minimum) =>
                run(
                  mode,
                  mode === "deposit"
                    ? "Deposit confirmed."
                    : "Withdrawal confirmed.",
                  async () => {
                    if (mode === "deposit") await wallet.acceptRound(config!);
                    return wallet.vaultCall(
                      config!,
                      mode,
                      mode === "deposit"
                        ? { from: address, amount: value, min_shares: minimum }
                        : { from: address, shares: value, min_amount: minimum },
                    );
                  },
                )
              }
            />
            {config && (
              <TestnetReserve
                config={config}
                address={address}
                busy={busy}
                run={(action) => run("reserve", "Vault funded.", action)}
              />
            )}
            <Send
              config={config}
              onPrivate={(done, action) => run("send", done, action)}
              address={address}
              balances={balances.data}
              busy={busy}
              onSend={(asset, to, value) =>
                run("send", `${asset} sent.`, () =>
                  wallet.send(config!, asset, to, value),
                )
              }
            />
            <Bridge
              address={address}
              onArrived={() => void balances.reload()}
              onCopy={(value) => void copyAddress(value)}
            />
            <Ask
              key={address}
              address={address}
              config={config}
              vault={vault.data}
              busy={busy}
              run={(done, action) => run("chat", done, action)}
            />
          </div>
        </div>
      </main>

      <footer className="mx-auto max-w-6xl space-y-1 px-4 pb-10 text-sm text-soft">
        <p>
          Testnet with test assets
          {config?.priceMode === "sim" ? " and simulated prices" : ""}
          . Funding can turn negative and returns are not guaranteed.
        </p>
        {config && (
          <a
            className="underline"
            href={explorer("contract", config.vault)}
            target="_blank"
            rel="noreferrer"
          >
            Vault contract
          </a>
        )}
      </footer>

      {status && (
        <div
          role="status"
          className={`fixed inset-x-4 bottom-4 z-20 mx-auto flex max-w-md items-start gap-3 rounded-xl border-l-4 bg-white p-4 text-sm shadow-lg ${status.ok ? "border-held" : "border-alert"}`}
        >
          <p className="min-w-0 flex-1 break-words">
            {status.text}{" "}
            {status.hash && (
              <a
                className="underline"
                href={explorer("tx", status.hash)}
                target="_blank"
                rel="noreferrer"
              >
                View transaction
              </a>
            )}
          </p>
          <button className="text-soft" onClick={() => setStatus(undefined)}>
            Close
          </button>
        </div>
      )}
    </>
  );
}
