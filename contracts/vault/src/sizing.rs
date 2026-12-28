//! Valuation and the on-chain rules that size each position.

use crate::*;

pub(crate) fn equity(market: &MarketClient, l: &NoetherLeg) -> i128 {
    match market.get_position(&l.position) {
        Some(_) => market.get_position_equity(&l.position).max(0),
        None => 0, // liquidated
    }
}

pub(crate) fn nav_of(env: &Env, c: &Config, r: &Rules) -> i128 {
    navs(env, c, r).0
}

/// The value that can be paid out now, and the value new shares are priced on.
/// The second also counts gains the buffer cannot cover yet, so a depositor
/// cannot buy in cheaply just before the buffer is topped up.
pub(crate) fn navs(env: &Env, c: &Config, r: &Rules) -> (i128, i128) {
    let mut total = idle(env, c);
    let mut gain = 0;
    for s in markets(env).iter() {
        if let Some(l) = leg(env, &s) {
            total += value(env, l.units, price_of(env, &c.oracle, &s, r.max_price_age));
            // `idle` already holds the set-aside dollars, so add only the gain or loss.
            gain += equity(&noether_market(env, c), &l) - l.aside;
        }
    }
    // No more gain than the buffer can pay.
    let buffer = get(env, &Key::Buffer);
    let paid = total + gain.min(buffer);
    (paid, paid + get(env, &Key::Owed) + (gain - buffer).max(0))
}

pub(crate) fn noether_router(env: &Env, c: &Config) -> RouterClient<'static> {
    RouterClient::new(env, &c.router)
}
pub(crate) fn noether_market(env: &Env, c: &Config) -> MarketClient<'static> {
    MarketClient::new(env, &noether_router(env, c).get_market())
}

/// The published funding rate, if it is still fresh.
pub(crate) fn funding(env: &Env, r: &Rules, symbol: &Symbol) -> Option<i128> {
    let f: Funding = env.storage().instance().get(&Key::Funding(symbol.clone()))?;
    (env.ledger().timestamp() <= f.at + r.max_price_age).then_some(f.rate_bps)
}

/// The fewest dollars (spot plus margin) that can open a position Noether accepts,
/// with one dollar spare for rounding.
pub(crate) fn min_budget(env: &Env, r: &Rules) -> i128 {
    let all = BPS + r.margin_bps as i128 + r.slippage_bps as i128;
    mul_div(env, noether::MIN_COLLATERAL, all, r.margin_bps as i128) + 10_000_000
}

/// Splits the dollars not yet in a position across markets, highest funding first.
/// A market gets up to its cap, or the smallest workable position if the cap is
/// below that. A remainder too small to open anything goes with the last one.
/// Equal rates keep the order the markets were listed in.
pub(crate) fn allocate(env: &Env, c: &Config, r: &Rules, nav: i128) -> Map<Symbol, i128> {
    let mut left = mul_div(env, nav, BPS - r.buffer_bps as i128, BPS);
    let deployable = left;
    let mut waiting: Vec<(Symbol, i128)> = Vec::new(env);
    for s in markets(env).iter() {
        if let Some(l) = leg(env, &s) {
            left -= value(env, l.units, price_of(env, &c.oracle, &s, r.max_price_age)) + l.aside;
        } else if let Some(rate) = funding(env, r, &s).filter(|x| *x >= r.enter_rate_bps) {
            let at = waiting.iter().position(|(_, other)| rate > other).map_or(waiting.len(), |i| i as u32);
            waiting.insert(at, (s, rate));
        }
    }
    let least = min_budget(env, r);
    let mut out = Map::new(env);
    for (s, _) in waiting.iter() {
        if left < least {
            break;
        }
        let cap: u32 = env.storage().instance().get(&Key::Weight(s.clone())).unwrap_or(0);
        if cap == 0 {
            continue;
        }
        let mut budget = mul_div(env, deployable, cap as i128, BPS).max(least).min(left);
        if left - budget < least {
            budget = left;
        }
        left -= budget;
        out.set(s, budget);
    }
    out
}

/// Hedge size the rules call for right now, in asset units. An open position is
/// either kept or closed, never resized.
pub(crate) fn target_of(env: &Env, c: &Config, r: &Rules, symbol: &Symbol, budgets: &Map<Symbol, i128>) -> (i128, i128, i128) {
    let price = price_of(env, &c.oracle, symbol, r.max_price_age);
    let rate = funding(env, r, symbol);
    let shown = rate.unwrap_or(0);
    let held = units(env, symbol);
    if held > 0 {
        let exit = rate.is_some_and(|x| x < r.exit_rate_bps);
        return (if exit { 0 } else { held }, price, shown);
    }
    let budget = budgets.get(symbol.clone()).unwrap_or(0);
    // Each dollar of hedge needs one dollar of spot plus the margin.
    let notional = mul_div(env, budget, BPS, BPS + r.margin_bps as i128);
    (mul_div(env, notional, PRICE, price), price, shown)
}
