#![no_std]
//! Xavier vault. Takes a settlement dollar, issues xvUSD, and holds each
//! tokenized asset against a short of the same size on Noether.
//!
//! The vault runs in rounds. Positions open during a round and all close when it
//! ends. Deposits are open at any time. Plain withdrawals happen between rounds;
//! leaving during one goes through `withdraw_early`, which unwinds the leaver's share.
//!
//! Position sizes come only from the on-chain rules. The strategist picks when
//! to sync a market; it cannot pick how much. Any trade that adds risk needs
//! the Sentinel's approval, and every step is sealed into a hash chain.
//!
//! Testnet only: Noether takes its own USDC. The vault swaps it one for one with
//! a reserve. On close, a loss moves to the reserve owner's buffer, a profit is
//! paid from it, and anything the buffer cannot cover is recorded as owed.

mod noether;
#[cfg(test)]
mod test;

pub use noether::{NoetherLeg, Position, PriceAttestation};
use noether::{MarketClient, RouterClient};

use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, symbol_short,
    token::TokenClient,
    vec,
    xdr::ToXdr,
    Address, BytesN, Env, IntoVal, Map, MuxedAddress, String, Symbol, Val, Vec,
};
use stellar_tokens::fungible::{Base, FungibleToken};
use xavier_common::{mul_div, price_of, value, DeskClient, BPS, PRICE, TTL_MAX, TTL_MIN};

/// Offsets that make share-price inflation through donations unprofitable.
const VIRTUAL: i128 = 1_000;
const MAX_MARKETS: u32 = 4;

#[contracttype]
enum Key {
    Config,
    Rules,
    Markets,
    Weight(Symbol),
    Leg(Symbol),
    Funding(Symbol),
    Supply,
    Paused,
    Buffer,
    Owed,
    RoundLength,
    RoundClose,
    Proposal(u64),
    ProposalCount,
    Record(u64),
    RecordCount,
    Head,
}

#[contracttype]
#[derive(Clone)]
pub struct Config {
    pub admin: Address,
    pub strategist: Address,
    pub sentinel: Address,
    /// Publishes Noether's funding rates.
    pub publisher: Address,
    pub usd: Address,
    pub oracle: Address,
    pub desk: Address,
    /// Noether's router.
    pub router: Address,
    /// Noether's own USDC.
    pub reserve: Address,
}

#[contracttype]
#[derive(Clone)]
pub struct Rules {
    /// Share of the vault kept in dollars.
    pub buffer_bps: u32,
    /// Short margin as a share of notional. Noether runs at 3x, so this is 3333.
    pub margin_bps: u32,
    /// Below this margin share, `protect` acts.
    pub min_margin_bps: u32,
    /// Funding needed to open or add.
    pub enter_rate_bps: i128,
    /// Funding below which the hedge is unwound.
    pub exit_rate_bps: i128,
    pub slippage_bps: u32,
    /// Largest price move allowed between proposal and execution.
    pub price_band_bps: u32,
    pub proposal_ttl: u64,
    pub max_price_age: u64,
    pub min_deposit: i128,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Status {
    Pending = 0,
    Approved = 1,
    Vetoed = 2,
    Executed = 3,
}

#[contracttype]
#[derive(Clone)]
pub struct Proposal {
    pub id: u64,
    pub symbol: Symbol,
    pub current: i128,
    pub target: i128,
    pub price: i128,
    pub rate_bps: i128,
    pub expires: u64,
    pub adds_risk: bool,
    pub status: Status,
}

#[contracttype]
#[derive(Clone)]
pub struct Record {
    pub seq: u64,
    pub kind: Symbol,
    pub proposal: u64,
    pub symbol: Symbol,
    /// sha256 of the off-chain explanation.
    pub note: BytesN<32>,
    pub prev: BytesN<32>,
    pub at: u64,
}

/// Annual funding in basis points. Positive means longs pay shorts.
#[contracttype]
#[derive(Clone)]
pub struct Funding {
    pub rate_bps: i128,
    pub at: u64,
}

#[contracttype]
#[derive(Clone)]
pub struct MarketView {
    pub symbol: Symbol,
    pub weight_bps: u32,
    pub units: i128,
    pub price: i128,
    pub spot_value: i128,
    pub perp_size: i128,
    pub perp_equity: i128,
    pub perp_pnl: i128,
    pub rate_bps: i128,
    pub target: i128,
}

#[contracttype]
#[derive(Clone)]
pub struct State {
    pub nav: i128,
    pub idle: i128,
    pub supply: i128,
    /// Dollars per xvUSD, 7 decimals.
    pub share_price: i128,
    pub paused: bool,
    pub markets: Vec<MarketView>,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadAmount = 101,
    Slippage = 102,
    Paused = 103,
    NothingToDo = 104,
    NotApproved = 105,
    Expired = 106,
    PriceMoved = 107,
    BadStatus = 108,
    UnknownProposal = 109,
    BadRules = 110,
    Healthy = 111,
    NotGuardian = 112,
    NoetherOpen = 113,
    ReserveShort = 114,
    Locked = 115,
    UnknownMarket = 116,
    MissingPrice = 117,
}

#[contractevent]
pub struct Deposit {
    #[topic]
    pub from: Address,
    pub amount: i128,
    pub shares: i128,
}

#[contractevent]
pub struct Withdraw {
    #[topic]
    pub from: Address,
    pub amount: i128,
    pub shares: i128,
}

#[contractevent]
pub struct Sealed {
    #[topic]
    pub kind: Symbol,
    #[topic]
    pub symbol: Symbol,
    pub seq: u64,
    pub proposal: u64,
    pub note: BytesN<32>,
    pub head: BytesN<32>,
}

#[contract]
pub struct Vault;

fn config(env: &Env) -> Config {
    env.storage().instance().extend_ttl(TTL_MIN, TTL_MAX);
    env.storage().instance().get(&Key::Config).unwrap()
}
fn rules(env: &Env) -> Rules {
    env.storage().instance().get(&Key::Rules).unwrap()
}
fn markets(env: &Env) -> Vec<Symbol> {
    env.storage().instance().get(&Key::Markets).unwrap_or(Vec::new(env))
}
fn leg(env: &Env, symbol: &Symbol) -> Option<NoetherLeg> {
    env.storage().instance().get(&Key::Leg(symbol.clone()))
}
fn set_leg(env: &Env, l: &NoetherLeg) {
    env.storage().instance().set(&Key::Leg(l.symbol.clone()), l);
}
fn units(env: &Env, symbol: &Symbol) -> i128 {
    leg(env, symbol).map_or(0, |l| l.units)
}
fn any_open(env: &Env) -> bool {
    markets(env).iter().any(|s| leg(env, &s).is_some())
}
fn supply(env: &Env) -> i128 {
    env.storage().instance().get(&Key::Supply).unwrap_or(0)
}
fn set_supply(env: &Env, v: i128) {
    env.storage().instance().set(&Key::Supply, &v);
}
fn paused(env: &Env) -> bool {
    env.storage().instance().get(&Key::Paused).unwrap_or(false)
}
fn get(env: &Env, key: &Key) -> i128 {
    env.storage().instance().get(key).unwrap_or(0)
}
fn idle(env: &Env, c: &Config) -> i128 {
    TokenClient::new(env, &c.usd).balance(&env.current_contract_address()) - get(env, &Key::Buffer)
}
/// Idle dollars that are not set aside for open shorts.
fn free(env: &Env, c: &Config) -> i128 {
    idle(env, c) - markets(env).iter().filter_map(|s| leg(env, &s)).map(|l| l.aside).sum::<i128>()
}

/// How long after a round closes users have to move money before the next may start.
const WITHDRAW_WINDOW: u64 = 86_400;

fn round_end(env: &Env) -> u64 {
    env.storage().instance().get(&Key::RoundClose).unwrap_or(0)
}
fn running(env: &Env) -> bool {
    env.ledger().timestamp() < round_end(env)
}
/// Plain withdrawals wait until the round is over and every position is closed.
fn require_between_rounds(env: &Env) {
    if running(env) {
        panic_with_error!(env, Error::Locked);
    }
    if any_open(env) {
        panic_with_error!(env, Error::NoetherOpen);
    }
}

fn equity(market: &MarketClient, l: &NoetherLeg) -> i128 {
    match market.get_position(&l.position) {
        Some(_) => market.get_position_equity(&l.position).max(0),
        None => 0, // liquidated
    }
}

fn nav_of(env: &Env, c: &Config, r: &Rules) -> i128 {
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
    total + gain.min(get(env, &Key::Buffer))
}

fn noether_router(env: &Env, c: &Config) -> RouterClient<'static> {
    RouterClient::new(env, &c.router)
}
fn noether_market(env: &Env, c: &Config) -> MarketClient<'static> {
    MarketClient::new(env, &noether_router(env, c).get_market())
}

/// The published funding rate, if it is still fresh.
fn funding(env: &Env, r: &Rules, symbol: &Symbol) -> Option<i128> {
    let f: Funding = env.storage().instance().get(&Key::Funding(symbol.clone()))?;
    (env.ledger().timestamp() <= f.at + r.max_price_age).then_some(f.rate_bps)
}

/// The fewest dollars (spot plus margin) that can open a position Noether accepts,
/// with one dollar spare for rounding.
fn min_budget(env: &Env, r: &Rules) -> i128 {
    let all = BPS + r.margin_bps as i128 + r.slippage_bps as i128;
    mul_div(env, noether::MIN_COLLATERAL, all, r.margin_bps as i128) + 10_000_000
}

/// Splits the dollars not yet in a position across markets, highest funding first.
/// A market gets up to its cap, or the smallest workable position if the cap is
/// below that. A remainder too small to open anything goes with the last one.
/// Equal rates keep the order the markets were listed in.
fn allocate(env: &Env, c: &Config, r: &Rules, nav: i128) -> Map<Symbol, i128> {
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
fn target_of(env: &Env, c: &Config, r: &Rules, symbol: &Symbol, budgets: &Map<Symbol, i128>) -> (i128, i128, i128) {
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

/// Lets a nested token transfer spend the vault's own balance.
fn allow_transfer(env: &Env, token: &Address, to: &Address, amount: i128) {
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
fn transfer_auth(env: &Env, token: &Address, to: &Address, amount: i128) -> InvokerContractAuthEntry {
    let args: Vec<Val> = (env.current_contract_address(), to.clone(), amount).into_val(env);
    InvokerContractAuthEntry::Contract(SubContractInvocation {
        context: ContractContext { contract: token.clone(), fn_name: symbol_short!("transfer"), args },
        sub_invocations: vec![env],
    })
}

/// Buys `add` units of spot and opens the matching short on Noether.
fn open_pair(env: &Env, c: &Config, r: &Rules, symbol: &Symbol, add: i128, price: i128, acceptable: i128, att: &PriceAttestation) {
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

/// Sells the spot, closes the short if Noether still has it, and settles.
fn close_pair(env: &Env, c: &Config, r: &Rules, l: &NoetherLeg, acceptable: i128, att: &PriceAttestation) -> (i128, i128) {
    let me = env.current_contract_address();
    // Anyone may close after a round, so the limit is bounded by the signed price.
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
fn settle(env: &Env, gain: i128) {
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
fn exit_slice(
    env: &Env,
    c: &Config,
    r: &Rules,
    l: &NoetherLeg,
    shares: i128,
    total: i128,
    att: &PriceAttestation,
) -> i128 {
    // The leaver picks the signed round, so every price in it must agree with the oracle.
    let oracle = price_of(env, &c.oracle, &l.symbol, r.max_price_age);
    let band = mul_div(env, oracle, r.price_band_bps as i128, BPS);
    if att.prices.is_empty() || att.prices.iter().any(|p| (mul_div(env, p, 10_000_000, 1) - oracle).abs() > band) {
        panic_with_error!(env, Error::PriceMoved);
    }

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

fn seal(env: &Env, kind: Symbol, proposal: u64, symbol: &Symbol, note: &BytesN<32>) {
    let seq: u64 = env.storage().instance().get(&Key::RecordCount).unwrap_or(0) + 1;
    let prev: BytesN<32> = env.storage().instance().get(&Key::Head).unwrap_or(BytesN::from_array(env, &[0; 32]));
    let record = Record {
        seq,
        kind: kind.clone(),
        proposal,
        symbol: symbol.clone(),
        note: note.clone(),
        prev,
        at: env.ledger().timestamp(),
    };
    let head: BytesN<32> = env.crypto().sha256(&record.clone().to_xdr(env)).into();
    let key = Key::Record(seq);
    env.storage().persistent().set(&key, &record);
    env.storage().persistent().extend_ttl(&key, TTL_MIN, TTL_MAX);
    env.storage().instance().set(&Key::RecordCount, &seq);
    env.storage().instance().set(&Key::Head, &head);
    Sealed { kind, symbol: symbol.clone(), seq, proposal, note: note.clone(), head }.publish(env);
}

fn proposal(env: &Env, id: u64) -> Proposal {
    match env.storage().persistent().get(&Key::Proposal(id)) {
        Some(p) => p,
        None => panic_with_error!(env, Error::UnknownProposal),
    }
}
fn save_proposal(env: &Env, p: &Proposal) {
    let key = Key::Proposal(p.id);
    env.storage().persistent().set(&key, p);
    env.storage().persistent().extend_ttl(&key, TTL_MIN, TTL_MAX);
}

fn check_rules(env: &Env, r: &Rules) {
    let ok = r.buffer_bps < 10_000
        && r.margin_bps == 3_333
        && r.min_margin_bps < r.margin_bps
        && r.exit_rate_bps <= r.enter_rate_bps
        && r.slippage_bps <= 500
        && r.price_band_bps <= 1_000
        && r.proposal_ttl > 0
        && r.max_price_age > 0
        && r.min_deposit > 0;
    if !ok {
        panic_with_error!(env, Error::BadRules);
    }
}

#[contractimpl]
impl Vault {
    pub fn __constructor(env: Env, config: Config, rules: Rules, round_length: u64) {
        check_rules(&env, &rules);
        if config.reserve == config.usd || round_length == 0 {
            panic_with_error!(&env, Error::BadRules);
        }
        env.storage().instance().set(&Key::Config, &config);
        env.storage().instance().set(&Key::Rules, &rules);
        env.storage().instance().set(&Key::RoundLength, &round_length);
        Base::set_metadata(&env, 7, String::from_str(&env, "Xavier xvUSD"), String::from_str(&env, "xvUSD"));
    }

    /// Adds Noether USDC to the reserve. No shares are minted: this is not a deposit.
    pub fn fund_reserve(env: Env, from: Address, amount: i128) {
        from.require_auth();
        if amount <= 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        TokenClient::new(&env, &config(&env).reserve).transfer(&from, &env.current_contract_address(), &amount);
    }

    pub fn testnet_reserve(env: Env) -> i128 {
        TokenClient::new(&env, &config(&env).reserve).balance(&env.current_contract_address())
    }

    pub fn withdraw_reserve(env: Env, amount: i128) {
        let c = config(&env);
        c.admin.require_auth();
        TokenClient::new(&env, &c.reserve).transfer(&env.current_contract_address(), &c.admin, &amount);
    }

    /// Depositor-token buffer that pays Noether profits. It pays what is owed first.
    pub fn fund_buffer(env: Env, from: Address, amount: i128) {
        from.require_auth();
        if amount <= 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        TokenClient::new(&env, &config(&env).usd).transfer(&from, &env.current_contract_address(), &amount);
        let owed = get(&env, &Key::Owed);
        let paid = owed.min(amount);
        env.storage().instance().set(&Key::Owed, &(owed - paid));
        env.storage().instance().set(&Key::Buffer, &(get(&env, &Key::Buffer) + amount - paid));
    }

    pub fn withdraw_buffer(env: Env, amount: i128) {
        let c = config(&env);
        c.admin.require_auth();
        let buffer = get(&env, &Key::Buffer);
        // Not while a short is open: its profit may need the buffer.
        if amount <= 0 || amount > buffer || any_open(&env) {
            panic_with_error!(&env, Error::BadAmount);
        }
        env.storage().instance().set(&Key::Buffer, &(buffer - amount));
        TokenClient::new(&env, &c.usd).transfer(&env.current_contract_address(), &c.admin, &amount);
    }

    pub fn testnet_buffer(env: Env) -> i128 {
        get(&env, &Key::Buffer)
    }

    pub fn testnet_owed(env: Env) -> i128 {
        get(&env, &Key::Owed)
    }

    pub fn noether_leg(env: Env, symbol: Symbol) -> Option<NoetherLeg> {
        leg(&env, &symbol)
    }

    pub fn set_funding(env: Env, symbol: Symbol, rate_bps: i128) {
        config(&env).publisher.require_auth();
        if !markets(&env).contains(&symbol) {
            panic_with_error!(&env, Error::UnknownMarket);
        }
        let at = env.ledger().timestamp();
        env.storage().instance().set(&Key::Funding(symbol), &Funding { rate_bps, at });
    }

    pub fn set_round_length(env: Env, seconds: u64) {
        config(&env).admin.require_auth();
        if seconds == 0 {
            panic_with_error!(&env, Error::BadRules);
        }
        env.storage().instance().set(&Key::RoundLength, &seconds);
    }

    /// When the running (or last) round closes, or zero before the first one.
    pub fn round_close(env: Env) -> u64 {
        round_end(&env)
    }

    pub fn start_round(env: Env) {
        config(&env).strategist.require_auth();
        // A round locks withdrawals, so a paused vault never starts one.
        if paused(&env) {
            panic_with_error!(&env, Error::Paused);
        }
        let length: u64 = env.storage().instance().get(&Key::RoundLength).unwrap_or(0);
        let end = round_end(&env);
        let now = env.ledger().timestamp();
        // An empty vault has nothing to run a round with.
        if supply(&env) == 0 || any_open(&env) || (end > 0 && now < end + WITHDRAW_WINDOW) {
            panic_with_error!(&env, Error::Locked);
        }
        let c = config(&env);
        let r = rules(&env);
        if allocate(&env, &c, &r, nav_of(&env, &c, &r)).is_empty() {
            panic_with_error!(&env, Error::NothingToDo);
        }
        env.storage().instance().set(&Key::RoundClose, &(now + length));
    }

    pub fn add_market(env: Env, symbol: Symbol, weight_bps: u32) {
        config(&env).admin.require_auth();
        let mut list = markets(&env);
        if !list.contains(&symbol) {
            list.push_back(symbol.clone());
        }
        env.storage().instance().set(&Key::Weight(symbol), &weight_bps);
        if weight_bps > 10_000 || list.len() > MAX_MARKETS {
            panic_with_error!(&env, Error::BadRules);
        }
        env.storage().instance().set(&Key::Markets, &list);
    }

    pub fn set_rules(env: Env, new: Rules) {
        config(&env).admin.require_auth();
        check_rules(&env, &new);
        env.storage().instance().set(&Key::Rules, &new);
    }

    pub fn deposit(env: Env, from: Address, amount: i128, min_shares: i128) -> i128 {
        from.require_auth();
        let c = config(&env);
        let r = rules(&env);
        if paused(&env) {
            panic_with_error!(&env, Error::Paused);
        }
        if amount < r.min_deposit {
            panic_with_error!(&env, Error::BadAmount);
        }
        // Priced on everything held, so joining mid-round neither dilutes nor gifts holders.
        let nav = nav_of(&env, &c, &r);
        let total = supply(&env);
        let shares = mul_div(&env, amount, total + VIRTUAL, nav + VIRTUAL);
        if shares <= 0 || shares < min_shares {
            panic_with_error!(&env, Error::Slippage);
        }
        TokenClient::new(&env, &c.usd).transfer(&from, &env.current_contract_address(), &amount);
        Base::mint(&env, &from, shares);
        set_supply(&env, total + shares);
        Deposit { from, amount, shares }.publish(&env);
        shares
    }

    /// Burns xvUSD for the same share of the vault's dollars. Works while paused.
    pub fn withdraw(env: Env, from: Address, shares: i128, min_amount: i128) -> i128 {
        from.require_auth();
        let c = config(&env);
        require_between_rounds(&env);
        let total = supply(&env);
        if shares <= 0 || shares > total {
            panic_with_error!(&env, Error::BadAmount);
        }
        let amount = mul_div(&env, idle(&env, &c), shares, total);
        if amount < min_amount {
            panic_with_error!(&env, Error::Slippage);
        }
        Base::update(&env, Some(&from), None, shares);
        set_supply(&env, total - shares);
        TokenClient::new(&env, &c.usd).transfer(&env.current_contract_address(), &from, &amount);
        Withdraw { from, amount, shares }.publish(&env);
        amount
    }

    /// Leaves while a round is running: unwinds the caller's share of every open pair
    /// and pays what it returned, plus their share of the idle dollars. The caller
    /// bears the trading costs. `atts` needs a fresh signed price for each open market.
    /// Works while paused.
    pub fn withdraw_early(
        env: Env,
        from: Address,
        shares: i128,
        min_amount: i128,
        atts: Vec<PriceAttestation>,
    ) -> i128 {
        from.require_auth();
        let c = config(&env);
        let r = rules(&env);
        let total = supply(&env);
        if shares <= 0 || shares > total {
            panic_with_error!(&env, Error::BadAmount);
        }
        let mut amount = mul_div(&env, free(&env, &c), shares, total);
        for s in markets(&env).iter() {
            let Some(l) = leg(&env, &s) else { continue };
            let Some(att) = atts.iter().find(|a| a.asset == s) else { panic_with_error!(&env, Error::MissingPrice) };
            amount += exit_slice(&env, &c, &r, &l, shares, total, &att);
        }
        if amount <= 0 || amount < min_amount {
            panic_with_error!(&env, Error::Slippage);
        }
        // Never dip into the dollars set aside for the shorts that stay open.
        if amount > free(&env, &c) {
            panic_with_error!(&env, Error::ReserveShort);
        }
        Base::update(&env, Some(&from), None, shares);
        set_supply(&env, total - shares);
        TokenClient::new(&env, &c.usd).transfer(&env.current_contract_address(), &from, &amount);
        Withdraw { from, amount, shares }.publish(&env);
        amount
    }

    /// Strategist asks to move one market to the size the rules call for.
    pub fn propose(env: Env, symbol: Symbol, note: BytesN<32>) -> u64 {
        let c = config(&env);
        c.strategist.require_auth();
        let r = rules(&env);
        if !markets(&env).contains(&symbol) {
            panic_with_error!(&env, Error::UnknownMarket);
        }
        let nav = nav_of(&env, &c, &r);
        let (target, price, rate_bps) = target_of(&env, &c, &r, &symbol, &allocate(&env, &c, &r, nav));
        let current = units(&env, &symbol);
        if target > current && !running(&env) {
            panic_with_error!(&env, Error::Locked);
        }
        if target == current {
            panic_with_error!(&env, Error::NothingToDo);
        }
        let id: u64 = env.storage().instance().get(&Key::ProposalCount).unwrap_or(0) + 1;
        env.storage().instance().set(&Key::ProposalCount, &id);
        save_proposal(
            &env,
            &Proposal {
                id,
                symbol: symbol.clone(),
                current,
                target,
                price,
                rate_bps,
                expires: env.ledger().timestamp() + r.proposal_ttl,
                adds_risk: target > current,
                status: Status::Pending,
            },
        );
        seal(&env, symbol_short!("propose"), id, &symbol, &note);
        id
    }

    pub fn sign_off(env: Env, id: u64, note: BytesN<32>) {
        config(&env).sentinel.require_auth();
        let mut p = proposal(&env, id);
        if p.status != Status::Pending {
            panic_with_error!(&env, Error::BadStatus);
        }
        p.status = Status::Approved;
        save_proposal(&env, &p);
        seal(&env, symbol_short!("approve"), id, &p.symbol, &note);
    }

    pub fn veto(env: Env, id: u64, note: BytesN<32>) {
        config(&env).sentinel.require_auth();
        let mut p = proposal(&env, id);
        if p.status == Status::Executed || p.status == Status::Vetoed {
            panic_with_error!(&env, Error::BadStatus);
        }
        p.status = Status::Vetoed;
        save_proposal(&env, &p);
        seal(&env, symbol_short!("veto"), id, &p.symbol, &note);
    }

    /// Carries out a proposal: opens the spot and short pair, or closes it.
    pub fn execute(env: Env, id: u64, acceptable_price: i128, att: PriceAttestation, note: BytesN<32>) {
        let c = config(&env);
        c.strategist.require_auth();
        let r = rules(&env);
        let mut p = proposal(&env, id);
        if p.status == Status::Vetoed || p.status == Status::Executed {
            panic_with_error!(&env, Error::BadStatus);
        }
        if env.ledger().timestamp() > p.expires {
            panic_with_error!(&env, Error::Expired);
        }
        if att.asset != p.symbol {
            panic_with_error!(&env, Error::BadStatus);
        }
        if p.adds_risk {
            if p.status != Status::Approved {
                panic_with_error!(&env, Error::NotApproved);
            }
            if !running(&env) {
                panic_with_error!(&env, Error::Locked);
            }
            if paused(&env) {
                panic_with_error!(&env, Error::Paused);
            }
            if leg(&env, &p.symbol).is_some() {
                panic_with_error!(&env, Error::NoetherOpen);
            }
            let nav = nav_of(&env, &c, &r);
            let (live_target, price, _) = target_of(&env, &c, &r, &p.symbol, &allocate(&env, &c, &r, nav));
            if (price - p.price).abs() > mul_div(&env, p.price, r.price_band_bps as i128, BPS) {
                panic_with_error!(&env, Error::PriceMoved);
            }
            // Never exceed what was approved, what the rules allow now, or
            // what the idle dollars can pay for above the buffer.
            let spare = free(&env, &c) - mul_div(&env, nav, r.buffer_bps as i128, BPS);
            let overhead = BPS + r.margin_bps as i128 + r.slippage_bps as i128;
            let affordable = mul_div(&env, mul_div(&env, spare.max(0), BPS, overhead), PRICE, price);
            let add = p.target.min(live_target).min(affordable);
            open_pair(&env, &c, &r, &p.symbol, add, price, acceptable_price, &att);
        } else {
            let Some(l) = leg(&env, &p.symbol) else { panic_with_error!(&env, Error::NothingToDo) };
            close_pair(&env, &c, &r, &l, acceptable_price, &att);
        }
        p.status = Status::Executed;
        save_proposal(&env, &p);
        seal(&env, symbol_short!("execute"), id, &p.symbol, &note);
    }

    /// Closes one pair without a proposal. Anyone may once the round is over;
    /// during a round only the strategist, Sentinel or admin.
    pub fn close(env: Env, caller: Address, symbol: Symbol, acceptable_price: i128, att: PriceAttestation) {
        let c = config(&env);
        caller.require_auth();
        if running(&env) && caller != c.strategist && caller != c.sentinel && caller != c.admin {
            panic_with_error!(&env, Error::NotGuardian);
        }
        let Some(l) = leg(&env, &symbol) else { panic_with_error!(&env, Error::NothingToDo) };
        close_pair(&env, &c, &rules(&env), &l, acceptable_price, &att);
        seal(&env, symbol_short!("close"), 0, &symbol, &BytesN::from_array(&env, &[0; 32]));
    }

    /// Permissionless safety net for a thinning short: tops its margin up from
    /// the reserve, setting aside as many depositor dollars.
    pub fn protect(env: Env, symbol: Symbol) {
        let c = config(&env);
        let r = rules(&env);
        let me = env.current_contract_address();
        let Some(mut l) = leg(&env, &symbol) else { panic_with_error!(&env, Error::NothingToDo) };
        let market = noether_market(&env, &c);
        let price = price_of(&env, &c.oracle, &symbol, r.max_price_age);
        let notional = value(&env, l.units, price);
        if market.get_position(&l.position).is_none() {
            panic_with_error!(&env, Error::NothingToDo);
        }
        let have = equity(&market, &l);
        if have >= mul_div(&env, notional, r.min_margin_bps as i128, BPS) {
            panic_with_error!(&env, Error::Healthy);
        }
        let need = mul_div(&env, notional, r.margin_bps as i128, BPS) - have;
        if free(&env, &c) < need || TokenClient::new(&env, &c.reserve).balance(&me) < need {
            panic_with_error!(&env, Error::ReserveShort);
        }
        env.authorize_as_current_contract(vec![&env, transfer_auth(&env, &c.reserve, &market.address, need)]);
        market.add_collateral(&me, &l.position, &need);
        l.aside += need;
        set_leg(&env, &l);
        seal(&env, symbol_short!("topup"), 0, &symbol, &BytesN::from_array(&env, &[0; 32]));
    }

    /// Stops deposits and new risk. The Sentinel or the admin may pause.
    pub fn pause(env: Env, caller: Address) {
        let c = config(&env);
        caller.require_auth();
        if caller != c.sentinel && caller != c.admin {
            panic_with_error!(&env, Error::NotGuardian);
        }
        env.storage().instance().set(&Key::Paused, &true);
    }

    pub fn unpause(env: Env) {
        config(&env).admin.require_auth();
        env.storage().instance().set(&Key::Paused, &false);
    }

    pub fn state(env: Env) -> State {
        let c = config(&env);
        let r = rules(&env);
        let nav = nav_of(&env, &c, &r);
        let total = supply(&env);
        let budgets = allocate(&env, &c, &r, nav);
        let mut views = Vec::new(&env);
        for s in markets(&env).iter() {
            let open = leg(&env, &s);
            let held = open.as_ref().map_or(0, |l| l.units);
            let perp_equity = open.as_ref().map_or(0, |l| equity(&noether_market(&env, &c), l));
            let perp_pnl = open.as_ref().map_or(0, |l| perp_equity - l.aside);
            let (target, price, rate_bps) = target_of(&env, &c, &r, &s, &budgets);
            views.push_back(MarketView {
                weight_bps: env.storage().instance().get(&Key::Weight(s.clone())).unwrap_or(0),
                symbol: s,
                units: held,
                price,
                spot_value: value(&env, held, price),
                perp_size: held,
                perp_equity,
                perp_pnl,
                rate_bps,
                target,
            });
        }
        State {
            nav,
            idle: idle(&env, &c),
            supply: total,
            share_price: mul_div(&env, nav + VIRTUAL, 10_000_000, total + VIRTUAL),
            paused: paused(&env),
            markets: views,
        }
    }

    pub fn get_config(env: Env) -> Config {
        config(&env)
    }
    pub fn get_rules(env: Env) -> Rules {
        rules(&env)
    }
    pub fn get_proposal(env: Env, id: u64) -> Proposal {
        proposal(&env, id)
    }
    pub fn proposal_count(env: Env) -> u64 {
        env.storage().instance().get(&Key::ProposalCount).unwrap_or(0)
    }
    pub fn get_record(env: Env, seq: u64) -> Option<Record> {
        env.storage().persistent().get(&Key::Record(seq))
    }
    pub fn record_count(env: Env) -> u64 {
        env.storage().instance().get(&Key::RecordCount).unwrap_or(0)
    }
    pub fn head(env: Env) -> BytesN<32> {
        env.storage().instance().get(&Key::Head).unwrap_or(BytesN::from_array(&env, &[0; 32]))
    }
    pub fn total_supply(env: Env) -> i128 {
        supply(&env)
    }
}

/// xvUSD is the vault contract itself, exposing the SEP-41 interface.
#[contractimpl(contracttrait)]
impl FungibleToken for Vault {
    type ContractType = Base;
}

