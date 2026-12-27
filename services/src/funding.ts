// Noether's funding rates. Its contracts have no call that returns them, so for now
// they are set by hand: NOETHER_FUNDING_BPS="BTC=900,ETH=700" (annual, positive means
// longs pay shorts). A market with no rate is never opened.
export function fundingRates(text = process.env.NOETHER_FUNDING_BPS ?? ''): Map<string, bigint> {
  const rates = new Map<string, bigint>();
  for (const entry of text.split(',').map((e) => e.trim()).filter(Boolean)) {
    const match = /^([A-Z]+)=(-?\d{1,6})$/.exec(entry);
    if (!match) throw new Error(`NOETHER_FUNDING_BPS entry "${entry}" is not SYMBOL=NUMBER`);
    rates.set(match[1]!, BigInt(match[2]!));
  }
  return rates;
}
