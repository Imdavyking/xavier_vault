//! Opening, closing and partially unwinding spot and short pairs.

use crate::*;

/// Lets a nested token transfer spend the vault's own balance.
pub(crate) fn allow_transfer(env: &Env, token: &Address, to: &Address, amount: i128) {
    let args: Vec<Val> = (env.current_contract_address(), to.clone(), amount).into_val(env);
    env.authorize_as_current_contract(vec![
        env,
        InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext { contract: token.clone(), fn_name: symbol_short!("transfer"), args },
            sub_invocations: vec![env],
        }),
    ]);
}

/// A token transfer the vault signs for a contract further down the call tree.
pub(crate) fn transfer_auth(env: &Env, token: &Address, to: &Address, amount: i128) -> InvokerContractAuthEntry {
    let args: Vec<Val> = (env.current_contract_address(), to.clone(), amount).into_val(env);
    InvokerContractAuthEntry::Contract(SubContractInvocation {
        context: ContractContext { contract: token.clone(), fn_name: symbol_short!("transfer"), args },
        sub_invocations: vec![env],
    })
}

/// Buys `add` units of spot and opens the matching short on Noether.
pub(crate) fn open_pair(env: &Env, c: &Config, r: &Rules, symbol: &Symbol, add: i128, price: i128, acceptable: i128, att: &PriceAttestation) {
    let me = env.current_contract_address();
    let margin = mul_div(env, value(env, add, price), r.margin_bps as i128, BPS);
    if margin < noether::MIN_COLLATERAL {
        panic_with_error!(env, Error::NothingToDo);
    }
    let token = TokenClient::new(env, &c.reserve);
    let before = token.balance(&me);
    if before < margin {
        panic_with_error!(env, Error::ReserveShort);
    }

    let desk = DeskClient::new(env, &c.desk);
    let cost = desk.quote_buy(symbol, &add);
    allow_transfer(env, &c.usd, &c.desk, cost);
    desk.buy(&me, symbol, &add, &cost);

    // The market is two calls deep, so its require_auth and the transfer need authorising.
    let router = noether_router(env, c);
    let market = router.get_market();
    let args: Vec<Val> =
        (me.clone(), symbol.clone(), margin, noether::LEVERAGE, noether::SHORT, acceptable).into_val(env);
    env.authorize_as_current_contract(vec![
        env,
        InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext { contract: market.clone(), fn_name: Symbol::new(env, "open_position"), args },
            sub_invocations: vec![env, transfer_auth(env, &c.reserve, &market, margin)],
        }),
    ]);
    let opened = router.open_with_price(&me, &margin, &noether::LEVERAGE, &noether::SHORT, &acceptable, att);
    let aside = before - token.balance(&me);
    set_leg(env, &NoetherLeg { symbol: symbol.clone(), units: add, position: opened.id, aside });
}

/// The caller picks the signed round, so every price in it must agree with the oracle.
/// Returns the oracle price.
fn check_signed(env: &Env, c: &Config, r: &Rules, symbol: &Symbol, att: &PriceAttestation) -> i128 {
    let oracle = price_of(env, &c.oracle, symbol, r.max_price_age);
    let band = mul_div(env, oracle, r.price_band_bps as i128, BPS);
    if att.prices.is_empty() || att.prices.iter().any(|p| (mul_div(env, p, 10_000_000, 1) - oracle).abs() > band) {
        panic_with_error!(env, Error::PriceMoved);
    }
    oracle
}

/// Sells the spot, closes the short if Noether still has it, and settles.
pub(crate) fn close_pair(env: &Env, c: &Config, r: &Rules, l: &NoetherLeg, acceptable: i128, att: &PriceAttestation) -> (i128, i128) {
    let me = env.current_contract_address();
    check_signed(env, c, r, &l.symbol, att);
    // The caller picks the limit, so it is bounded by the signed price.
    let signed = att.prices.get(0).unwrap_or(0);
    let cap = mul_div(env, signed, BPS + 100, BPS);
    if att.asset != l.symbol || acceptable <= 0 || acceptable > cap {
        panic_with_error!(env, Error::Slippage);
    }

    let desk = DeskClient::new(env, &c.desk);
    let floor = mul_div(env, desk.quote_sell(&l.symbol, &l.units), BPS - r.slippage_bps as i128, BPS);
    allow_transfer(env, &desk.token(&l.symbol), &c.desk, l.units);
    let proceeds = desk.sell(&me, &l.symbol, &l.units, &floor);

    let token = TokenClient::new(env, &c.reserve);
    let before = token.balance(&me);
    let router = noether_router(env, c);
    let market = router.get_market();
    if MarketClient::new(env, &market).get_position(&l.position).is_some() {
        let args: Vec<Val> = (me.clone(), l.position, acceptable).into_val(env);
        env.authorize_as_current_contract(vec![
            env,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext { contract: market, fn_name: Symbol::new(env, "close_position"), args },
                sub_invocations: vec![env],
            }),
        ]);
        router.close_with_price(&me, &l.position, &acceptable, att);
    }
    let returned = token.balance(&me) - before;
    settle(env, returned - l.aside);
    env.storage().instance().remove(&Key::Leg(l.symbol.clone()));
    (proceeds, returned)
}

/// Books a short's gain or loss against the reserve owner's buffer.
pub(crate) fn settle(env: &Env, gain: i128) {
    let buffer = get(env, &Key::Buffer);
    let paid = gain.min(buffer);
    env.storage().instance().set(&Key::Buffer, &(buffer - paid));
    env.storage().instance().set(&Key::Owed, &(get(env, &Key::Owed) + gain - paid));
}

/// Unwinds `shares / total` of one pair for someone leaving early and returns the
/// dollars that are theirs.
///
/// Noether keeps at least its minimum collateral in a position. Where a slice would
/// leave less, the whole pair closes: the leaver still gets only their share, and
/// pays the whole cost of closing so the holders who stay do not.
pub(crate) fn exit_slice(
    env: &Env,
    c: &Config,
    r: &Rules,
    l: &NoetherLeg,
    shares: i128,
    total: i128,
    att: &PriceAttestation,
) -> i128 {
    // Checked before the slice is sized, so a bad round fails even if nothing comes off.
    let oracle = check_signed(env, c, r, &l.symbol, att);

    let me = env.current_contract_address();
    let router = noether_router(env, c);
    let market = router.get_market();
    let client = MarketClient::new(env, &market);
    let position = client.get_position(&l.position);
    let free_before = free(env, c);

    // Some only when Noether will let this slice come off by itself. A short with
    // nothing left in it closes whole.
    let slice = position.as_ref().filter(|_| equity(&client, l) > 0).and_then(|p| {
        let close_size = mul_div(env, p.size, shares, total);
        let left = p.collateral - mul_div(env, p.collateral, close_size, p.size);
        (close_size < p.size && left >= noether::MIN_COLLATERAL).then_some(close_size)
    });

    let Some(close_size) = slice else {
        let equity_before = equity(&client, l);
        let acceptable = mul_div(env, att.prices.get_unchecked(0), BPS + 100, BPS);
        let (proceeds, returned) = close_pair(env, c, r, l, acceptable, att);
        let cost = (value(env, l.units, oracle) - proceeds).max(0) + (equity_before - returned).max(0);
        seal(env, symbol_short!("close"), 0, &l.symbol, &BytesN::from_array(env, &[0; 32]));
        return mul_div(env, free(env, c) - free_before, shares, total) - mul_div(env, cost, total - shares, total);
    };

    let units = mul_div(env, l.units, shares, total);
    if close_size == 0 || units == 0 {
        return 0;
    }
    let aside = mul_div(env, l.aside, shares, total);

    let desk = DeskClient::new(env, &c.desk);
    let floor = mul_div(env, desk.quote_sell(&l.symbol, &units), BPS - r.slippage_bps as i128, BPS);
    allow_transfer(env, &desk.token(&l.symbol), &c.desk, units);
    desk.sell(&me, &l.symbol, &units, &floor);

    let token = TokenClient::new(env, &c.reserve);
    let before = token.balance(&me);
    let args: Vec<Val> = (me.clone(), l.position, close_size).into_val(env);
    env.authorize_as_current_contract(vec![
        env,
        InvokerContractAuthEntry::Contract(SubContractInvocation {
            context: ContractContext { contract: market, fn_name: Symbol::new(env, "close_position_partial"), args },
            sub_invocations: vec![env],
        }),
    ]);
    router.close_partial_with_price(&me, &l.position, &close_size, att);
    // The call's return value leaves out funding and fees, so measure what arrived.
    settle(env, token.balance(&me) - before - aside);
    set_leg(
        env,
        &NoetherLeg { symbol: l.symbol.clone(), units: l.units - units, position: l.position, aside: l.aside - aside },
    );
    free(env, c) - free_before
}
