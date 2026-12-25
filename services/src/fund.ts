// Funds an account from testnet friendbot when it does not exist yet.
import { Horizon, Keypair } from "@stellar/stellar-sdk";
import { env } from "./config.ts";

const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";
const horizonUrl =
  process.env.HORIZON_URL ?? "https://horizon-testnet.stellar.org";

/**
 * Friendbot only creates missing accounts; it cannot top up an existing one.
 * Does nothing on any network other than testnet.
 */
export async function ensureFunded(
  pair: Keypair,
): Promise<"exists" | "funded" | "skipped"> {
  if (env.passphrase !== TESTNET_PASSPHRASE) return "skipped";
  try {
    await new Horizon.Server(horizonUrl).loadAccount(pair.publicKey());
    return "exists";
  } catch (error) {
    if ((error as { response?: { status?: number } }).response?.status !== 404)
      throw error;
  }
  const res = await fetch(
    `https://friendbot.stellar.org?addr=${pair.publicKey()}`,
    {
      signal: AbortSignal.timeout(20_000),
    },
  );
  if (!res.ok) throw new Error(`friendbot failed with status ${res.status}`);
  return "funded";
}
