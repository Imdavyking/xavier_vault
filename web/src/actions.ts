// Runs an action the user has confirmed, with the same calls the forms use.
import type { Config, Vault } from './api.ts';
import type { Action } from './chat.ts';
import * as wallet from './wallet.ts';

export async function perform(c: Config, address: string, vault: Vault | undefined, a: Action): Promise<string | void> {
  if (a.action === 'deposit' || a.action === 'withdraw') {
    if (!vault) throw new Error('The vault has not loaded yet. Try again.');
    const value = wallet.toUnits(a.amount!);
    const deposit = a.action === 'deposit';
    // Accept up to 1% less than the current quote.
    const minimum = wallet.toUnits(((deposit ? Number(a.amount) / vault.xvUsdPrice : Number(a.amount) * vault.xvUsdPrice) * 0.99).toFixed(7));
    return wallet.vaultCall(c, a.action, deposit
      ? { from: address, amount: value, min_shares: minimum }
      : { from: address, shares: value, min_amount: minimum });
  }
  if (a.action === 'send') return wallet.send(c, a.asset!, a.to!, a.amount!);

  // Loaded on first use: the proving libraries are large.
  const { open } = await import('./confidential.ts');
  const hidden = await open(c, 'xvUSD');
  const { registered } = await hidden.balance();
  if (a.action === 'enable_private') {
    if (registered) return;
    return hidden.register();
  }
  if (!registered) throw new Error('Turn on private xvUSD first.');
  const amount = wallet.toUnits(a.amount!);
  if (a.action === 'move_to_private') return hidden.moveIn(amount);
  if (a.action === 'move_to_public') return hidden.moveOut(amount);
  return hidden.send(a.to!, amount);
}
