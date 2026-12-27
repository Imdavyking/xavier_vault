import { contract } from "@stellar/stellar-sdk";
import { useCallback, useEffect, useState } from "react";
import type { Config } from "../api.ts";
import * as wallet from "../wallet.ts";

interface Props {
  config: Config;
  address: string | null;
  busy: string;
  run: (action: () => Promise<string>) => Promise<boolean>;
}

/** Tops up the vault's Noether USDC with the passkey wallet. */
export function TestnetReserve({ config, address, busy, run }: Props) {
  const [reserve, setReserve] = useState<bigint>();
  const [amount, setAmount] = useState("");

  const load = useCallback(async () => {
    try {
      const vault = (await contract.Client.from({ contractId: config.vault, rpcUrl: config.rpcUrl, networkPassphrase: config.passphrase })) as any;
      setReserve((await vault.testnet_reserve()).result);
    } catch {
      // An older deployment has no reserve: show nothing.
    }
  }, [config]);

  useEffect(() => void load(), [load]);

  if (reserve === undefined) return null;

  async function fund() {
    const ok = await run(() => wallet.vaultCall(config, "fund_reserve", { from: address, amount: wallet.toUnits(amount) }));
    if (ok) {
      setAmount("");
      await load();
    }
  }
  return (
    <section className="space-y-3 rounded-xl border border-alert/40 p-4 text-sm">
      <h2 className="font-bold">Testnet mode: Noether USDC reserve</h2>
      <p>
        In the vault: {(Number(reserve) / 1e7).toLocaleString()} Noether USDC. Noether's testnet takes its own USDC for margin, so the project supplies it. You don't need to add any to deposit, and adding it earns no shares.
      </p>
      {address ? (
        <>
          <p className="break-all text-soft">Your wallet must hold the token first: {address}</p>
          <input
            className="w-full rounded-lg border p-2"
            inputMode="decimal"
            placeholder="Amount"
            aria-label="Amount"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <button
            className="w-full rounded-lg border p-2 font-bold disabled:opacity-50"
            disabled={!!busy || !amount}
            onClick={() => void fund()}
          >
            Fund reserve (Noether USDC)
          </button>
        </>
      ) : (
        <p>Sign in with your passkey to fund it.</p>
      )}
    </section>
  );
}
