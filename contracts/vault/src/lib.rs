#![no_std]
//! Xavier vault. Takes a settlement dollar, issues xvUSD, and holds each
//! tokenized asset against a short perp of exactly the same size.
//!
//! Position sizes come only from the on-chain rules. The strategist picks when
//! to sync a market; it cannot pick how much. Any trade that adds risk needs
//! the Sentinel's approval, and every step is sealed into a hash chain.

mod noether;
#[cfg(test)]
mod test;

pub use noether::{NoetherLeg, PriceAttestation};
use noether::{MarketClient, RouterClient};

use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, symbol_short,
    token::TokenClient,
    vec,
    xdr::ToXdr,
    Address, BytesN, Env, IntoVal, MuxedAddress, String, Symbol, Val, Vec,
};
use stellar_tokens::fungible::{Base, FungibleToken};
use xavier_common::{mul_div, price_of, value, DeskClient, PerpClient, BPS, PRICE, TTL_MAX, TTL_MIN};

/// Offsets that make share-price inflation through donations unprofitable.
const VIRTUAL: i128 = 1_000;
const MAX_MARKETS: u32 = 4;

#[contracttype]
enum Key {
    Config,
    Rules,
    Markets,
    Weight(Symbol),
    Units(Symbol),
    Supply,
    Paused,
    TestnetMode,
    TestnetUsdc,
    Router,
    Leg,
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
    pub usd: Address,
    pub oracle: Address,
    pub desk: Address,
    pub perp: Address,
}

#[contracttype]
#[derive(Clone)]
pub struct Rules {
    /// Share of the vault kept in dollars.
    pub buffer_bps: u32,
    /// Perp margin as a share of notional. 3333 is about 3x.
    pub margin_bps: u32,
    /// Below this margin share, `protect` acts.
    pub min_margin_bps: u32,
    /// Funding needed to open or add.
    pub enter_rate_bps: i128,
    /// Funding below which the hedge is unwound.
    pub exit_rate_bps: i128,
    /// Smallest change worth trading, as a share of the vault.
    pub drift_bps: u32,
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
fn units(env: &Env, symbol: &Symbol) -> i128 {
    env.storage().instance().get(&Key::Units(symbol.clone())).unwrap_or(0)
}
fn set_units(env: &Env, symbol: &Symbol, v: i128) {
    env.storage().instance().set(&Key::Units(symbol.clone()), &v);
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
fn idle(env: &Env, c: &Config) -> i128 {
    TokenClient::new(env, &c.usd).balance(&env.current_contract_address()) - get(env, &Key::Buffer)
}
fn get(env: &Env, key: &Key) -> i128 {
    env.storage().instance().get(key).unwrap_or(0)
}
fn leg(env: &Env) -> Option<NoetherLeg> {
    env.storage().instance().get(&Key::Leg)
}
/// Idle dollars that are not set aside for an open Noether short.
fn free(env: &Env, c: &Config) -> i128 {
    idle(env, c) - leg(env).map_or(0, |l| l.aside)
}

/// How long after a round closes users have to withdraw before the next may start.
const WITHDRAW_WINDOW: u64 = 86_400;

fn rounds_on(env: &Env) -> bool {
    env.storage().instance().get::<_, u64>(&Key::RoundLength).unwrap_or(0) > 0
}
fn round_end(env: &Env) -> u64 {
    env.storage().instance().get(&Key::RoundClose).unwrap_or(0)
}
/// Rounds are in use and none is running.
fn between_rounds(env: &Env) -> bool {
    rounds_on(env) && env.ledger().timestamp() >= round_end(env)
}

fn nav_of(env: &Env, c: &Config, r: &Rules) -> i128 {
    let me = env.current_contract_address();
    let perp = PerpClient::new(env, &c.perp);
    let mut total = idle(env, c);
    for s in markets(env).iter() {
        let held = units(env, &s);
        if held > 0 {
            total += value(env, held, price_of(env, &c.oracle, &s, r.max_price_age));
            total += perp.position(&me, &s, &false).equity.max(0);
        }
    }
    if let Some(l) = leg(env) {
        total += value(env, l.units, price_of(env, &c.oracle, &l.symbol, r.max_price_age));
        let market = noether_market(env);
        let equity = match market.get_position(&l.position) {
            Some(_) => market.get_position_equity(&l.position).max(0),
            None => 0, // liquidated
        };
        // `idle` already holds the set-aside dollars, so add only the gain or loss,
        // and no more gain than the buffer can pay.
        total += (equity - l.aside).min(get(env, &Key::Buffer));
    }
    total
}

fn noether_router(env: &Env) -> RouterClient<'static> {
    RouterClient::new(env, &env.storage().instance().get(&Key::Router).unwrap())
}
fn noether_market(env: &Env) -> MarketClient<'static> {
    MarketClient::new(env, &noether_router(env).get_market())
}
fn reserve_token(env: &Env) -> Address {
    env.storage().instance().get(&Key::TestnetUsdc).unwrap()
}

/// Hedge size the rules call for right now, in asset units.
fn target_of(env: &Env, c: &Config, r: &Rules, symbol: &Symbol, nav: i128) -> (i128, i128, i128) {
    let price = price_of(env, &c.oracle, symbol, r.max_price_age);
    let rate = PerpClient::new(env, &c.perp).funding_rate(symbol);
    let held = units(env, symbol);
    let wanted = rate >= r.enter_rate_bps || (held > 0 && rate >= r.exit_rate_bps);
    if !wanted {
        return (0, price, rate);
    }
    let weight: u32 = env.storage().instance().get(&Key::Weight(symbol.clone())).unwrap();
    let deployable = mul_div(env, nav, BPS - r.buffer_bps as i128, BPS);
    let budget = mul_div(env, deployable, weight as i128, BPS);
    // Each dollar of hedge needs one dollar of spot plus the perp margin.
    let notional = mul_div(env, budget, BPS, BPS + r.margin_bps as i128);
    (mul_div(env, notional, PRICE, price), price, rate)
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

/// Adds `add` units of spot and the same size of short.
fn increase(env: &Env, c: &Config, r: &Rules, symbol: &Symbol, add: i128, price: i128) {
    if leg(env).is_some_and(|l| l.symbol == *symbol) {
        panic_with_error!(env, Error::NoetherOpen);
    }
    let me = env.current_contract_address();
    let desk = DeskClient::new(env, &c.desk);
    let cost = desk.quote_buy(symbol, &add);
    let perp = PerpClient::new(env, &c.perp);
    let notional = value(env, add, price);
    // Margin also covers the opening fee so the ratio after fees is on rule.
    let margin = mul_div(env, notional, r.margin_bps as i128 + perp.fee_bps() as i128, BPS);

    allow_transfer(env, &c.usd, &c.desk, cost);
    desk.buy(&me, symbol, &add, &cost);
    allow_transfer(env, &c.usd, &c.perp, margin);
    perp.open(&me, symbol, &false, &add, &margin);
    set_units(env, symbol, units(env, symbol) + add);
}

/// Removes `cut` units from both legs. Returns the dollars received.
fn decrease(env: &Env, c: &Config, r: &Rules, symbol: &Symbol, cut: i128) -> i128 {
    let me = env.current_contract_address();
    let perp = PerpClient::new(env, &c.perp);
    let short = perp.position(&me, symbol, &false).size.min(cut);
    let mut got = 0;
    if short > 0 {
        got += perp.close(&me, symbol, &false, &short);
    }
    let desk = DeskClient::new(env, &c.desk);
    let floor = mul_div(env, desk.quote_sell(symbol, &cut), BPS - r.slippage_bps as i128, BPS);
    let token = desk.token(symbol);
    allow_transfer(env, &token, &c.desk, cut);
    got += desk.sell(&me, symbol, &cut, &floor);
    set_units(env, symbol, units(env, symbol) - cut);
    got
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
        && r.margin_bps >= 1_000
        && r.margin_bps <= 10_000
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
    pub fn __constructor(env: Env, config: Config, rules: Rules) {
        check_rules(&env, &rules);
        env.storage().instance().set(&Key::Config, &config);
        env.storage().instance().set(&Key::Rules, &rules);
        Base::set_metadata(&env, 7, String::from_str(&env, "Xavier xvUSD"), String::from_str(&env, "xvUSD"));
    }

    /// Testnet only: Noether's perp takes its own USDC, not the one users deposit.
    /// The reserve of it held here is never counted in the share price.
    pub fn set_testnet_mode(env: Env, on: bool, reserve_token: Address) {
        let c = config(&env);
        c.admin.require_auth();
        if reserve_token == c.usd {
            panic_with_error!(&env, Error::BadRules);
        }
        env.storage().instance().set(&Key::TestnetMode, &on);
        env.storage().instance().set(&Key::TestnetUsdc, &reserve_token);
    }

    pub fn testnet_mode(env: Env) -> bool {
        env.storage().instance().get(&Key::TestnetMode).unwrap_or(false)
    }

    /// Adds to the reserve. No shares are minted: this is not a deposit.
    pub fn fund_reserve(env: Env, from: Address, amount: i128) {
        from.require_auth();
        if !Self::testnet_mode(env.clone()) || amount <= 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        let token: Address = env.storage().instance().get(&Key::TestnetUsdc).unwrap();
        TokenClient::new(&env, &token).transfer(&from, &env.current_contract_address(), &amount);
    }

    pub fn testnet_reserve(env: Env) -> i128 {
        match env.storage().instance().get::<_, Address>(&Key::TestnetUsdc) {
            Some(token) => TokenClient::new(&env, &token).balance(&env.current_contract_address()),
            None => 0,
        }
    }

    /// The admin can take the reserve back, also after testnet mode is off.
    pub fn withdraw_reserve(env: Env, amount: i128) {
        let c = config(&env);
        c.admin.require_auth();
        let token: Address = env.storage().instance().get(&Key::TestnetUsdc).unwrap();
        TokenClient::new(&env, &token).transfer(&env.current_contract_address(), &c.admin, &amount);
    }

    pub fn set_noether(env: Env, router: Address) {
        config(&env).admin.require_auth();
        if leg(&env).is_some() {
            panic_with_error!(&env, Error::NoetherOpen);
        }
        env.storage().instance().set(&Key::Router, &router);
    }

    /// Depositor-token buffer that pays Noether profits. It pays what is owed first.
    pub fn fund_buffer(env: Env, from: Address, amount: i128) {
        from.require_auth();
        if !Self::testnet_mode(env.clone()) || amount <= 0 {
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
        if amount <= 0 || amount > buffer || leg(&env).is_some() {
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

    pub fn noether_leg(env: Env) -> Option<NoetherLeg> {
        leg(&env)
    }

    /// Carries out an approved proposal with the short on Noether: buys the spot
    /// and opens the short in one call. One such pair can be open at a time.
    pub fn open_noether(env: Env, id: u64, acceptable_price: i128, att: PriceAttestation, note: BytesN<32>) {
        let c = config(&env);
        c.strategist.require_auth();
        let r = rules(&env);
        let mut p = proposal(&env, id);
        if !p.adds_risk || p.status != Status::Approved {
            panic_with_error!(&env, Error::NotApproved);
        }
        if between_rounds(&env) {
            panic_with_error!(&env, Error::Locked);
        }
        if paused(&env) {
            panic_with_error!(&env, Error::Paused);
        }
        if env.ledger().timestamp() > p.expires {
            panic_with_error!(&env, Error::Expired);
        }
        if leg(&env).is_some() || units(&env, &p.symbol) > 0 {
            panic_with_error!(&env, Error::NoetherOpen);
        }
        if !Self::testnet_mode(env.clone()) || att.asset != p.symbol {
            panic_with_error!(&env, Error::BadStatus);
        }
        let nav = nav_of(&env, &c, &r);
        let (live_target, price, _) = target_of(&env, &c, &r, &p.symbol, nav);
        if (price - p.price).abs() > mul_div(&env, p.price, r.price_band_bps as i128, BPS) {
            panic_with_error!(&env, Error::PriceMoved);
        }
        let spare = idle(&env, &c) - mul_div(&env, nav, r.buffer_bps as i128, BPS);
        let overhead = BPS + r.margin_bps as i128 + r.slippage_bps as i128;
        let affordable = mul_div(&env, mul_div(&env, spare.max(0), BPS, overhead), PRICE, price);
        let add = p.target.min(live_target).min(affordable);
        let margin = mul_div(&env, value(&env, add.max(0), price), r.margin_bps as i128, BPS);
        if margin < noether::MIN_COLLATERAL {
            panic_with_error!(&env, Error::NothingToDo);
        }
        let token = reserve_token(&env);
        let me = env.current_contract_address();
        let before = TokenClient::new(&env, &token).balance(&me);
        if before < margin {
            panic_with_error!(&env, Error::ReserveShort);
        }

        let desk = DeskClient::new(&env, &c.desk);
        let cost = desk.quote_buy(&p.symbol, &add);
        allow_transfer(&env, &c.usd, &c.desk, cost);
        desk.buy(&me, &p.symbol, &add, &cost);

        // The market is two calls deep, so its require_auth and the transfer need authorising.
        let router = noether_router(&env);
        let market = router.get_market();
        let args: Vec<Val> =
            (me.clone(), p.symbol.clone(), margin, noether::LEVERAGE, noether::SHORT, acceptable_price).into_val(&env);
        let pay: Vec<Val> = (me.clone(), market.clone(), margin).into_val(&env);
        env.authorize_as_current_contract(vec![
            &env,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext { contract: market, fn_name: Symbol::new(&env, "open_position"), args },
                sub_invocations: vec![
                    &env,
                    InvokerContractAuthEntry::Contract(SubContractInvocation {
                        context: ContractContext { contract: token.clone(), fn_name: symbol_short!("transfer"), args: pay },
                        sub_invocations: vec![&env],
                    }),
                ],
            }),
        ]);
        let opened = router.open_with_price(&me, &margin, &noether::LEVERAGE, &noether::SHORT, &acceptable_price, &att);
        let position: u64 = opened.get(symbol_short!("id")).unwrap().into_val(&env);
        let aside = before - TokenClient::new(&env, &token).balance(&me);
        env.storage().instance().set(&Key::Leg, &NoetherLeg { symbol: p.symbol.clone(), units: add, position, aside });

        p.status = Status::Executed;
        save_proposal(&env, &p);
        seal(&env, symbol_short!("execute"), id, &p.symbol, &note);
    }

    /// Sells the spot, closes the short if Noether still has it, and settles.
    pub fn close_noether(env: Env, caller: Address, acceptable_price: i128, att: PriceAttestation) {
        let c = config(&env);
        caller.require_auth();
        if caller != c.strategist && caller != c.sentinel && caller != c.admin {
            panic_with_error!(&env, Error::NotGuardian);
        }
        let Some(l) = leg(&env) else { panic_with_error!(&env, Error::NothingToDo) };
        let r = rules(&env);
        let me = env.current_contract_address();

        let desk = DeskClient::new(&env, &c.desk);
        let floor = mul_div(&env, desk.quote_sell(&l.symbol, &l.units), BPS - r.slippage_bps as i128, BPS);
        allow_transfer(&env, &desk.token(&l.symbol), &c.desk, l.units);
        desk.sell(&me, &l.symbol, &l.units, &floor);

        let token = TokenClient::new(&env, &reserve_token(&env));
        let before = token.balance(&me);
        let router = noether_router(&env);
        let market = router.get_market();
        if MarketClient::new(&env, &market).get_position(&l.position).is_some() {
            let args: Vec<Val> = (me.clone(), l.position, acceptable_price).into_val(&env);
            env.authorize_as_current_contract(vec![
                &env,
                InvokerContractAuthEntry::Contract(SubContractInvocation {
                    context: ContractContext { contract: market, fn_name: Symbol::new(&env, "close_position"), args },
                    sub_invocations: vec![&env],
                }),
            ]);
            router.close_with_price(&me, &l.position, &acceptable_price, &att);
        }
        let gain = token.balance(&me) - before - l.aside;

        let buffer = get(&env, &Key::Buffer);
        let paid = gain.min(buffer);
        env.storage().instance().set(&Key::Buffer, &(buffer - paid));
        env.storage().instance().set(&Key::Owed, &(get(&env, &Key::Owed) + gain - paid));
        env.storage().instance().remove(&Key::Leg);
    }

    /// Zero turns rounds off. A change applies from the next round.
    pub fn set_round_length(env: Env, seconds: u64) {
        config(&env).admin.require_auth();
        env.storage().instance().set(&Key::RoundLength, &seconds);
    }

    /// When the running (or last) round closes, or zero if rounds are off.
    pub fn round_close(env: Env) -> u64 {
        if rounds_on(&env) { round_end(&env) } else { 0 }
    }

    pub fn start_round(env: Env) {
        config(&env).strategist.require_auth();
        let length: u64 = env.storage().instance().get(&Key::RoundLength).unwrap_or(0);
        let end = round_end(&env);
        let now = env.ledger().timestamp();
        if length == 0 || leg(&env).is_some() || (end > 0 && now < end + WITHDRAW_WINDOW) {
            panic_with_error!(&env, Error::Locked);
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
        let mut sum = 0u32;
        for s in list.iter() {
            sum += env.storage().instance().get::<_, u32>(&Key::Weight(s)).unwrap();
        }
        if sum > 10_000 || list.len() > MAX_MARKETS {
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
        if between_rounds(&env) || leg(&env).is_some() {
            panic_with_error!(&env, Error::Locked);
        }
        if amount < r.min_deposit {
            panic_with_error!(&env, Error::BadAmount);
        }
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

    /// Burns xvUSD and unwinds the same fraction of every holding, so each
    /// withdrawer bears their own exit costs. Works while paused.
    pub fn withdraw(env: Env, from: Address, shares: i128, min_amount: i128) -> i128 {
        from.require_auth();
        let c = config(&env);
        let r = rules(&env);
        if leg(&env).is_some() {
            panic_with_error!(&env, Error::NoetherOpen);
        }
        if rounds_on(&env) && env.ledger().timestamp() < round_end(&env) {
            panic_with_error!(&env, Error::Locked);
        }
        let total = supply(&env);
        if shares <= 0 || shares > total {
            panic_with_error!(&env, Error::BadAmount);
        }
        Base::update(&env, Some(&from), None, shares);
        set_supply(&env, total - shares);

        let mut amount = mul_div(&env, idle(&env, &c), shares, total);
        for s in markets(&env).iter() {
            let held = units(&env, &s);
            let cut = mul_div(&env, held, shares, total);
            if cut > 0 {
                amount += decrease(&env, &c, &r, &s, cut);
            }
        }
        if amount < min_amount {
            panic_with_error!(&env, Error::Slippage);
        }
        TokenClient::new(&env, &c.usd).transfer(&env.current_contract_address(), &from, &amount);
        Withdraw { from, amount, shares }.publish(&env);
        amount
    }

    /// Strategist asks to move one market to the size the rules call for.
    pub fn propose(env: Env, symbol: Symbol, note: BytesN<32>) -> u64 {
        let c = config(&env);
        c.strategist.require_auth();
        let r = rules(&env);
        let nav = nav_of(&env, &c, &r);
        let (target, price, rate_bps) = target_of(&env, &c, &r, &symbol, nav);
        let current = units(&env, &symbol);
        let change = value(&env, (target - current).abs(), price);
        let full_exit = target == 0 && current > 0;
        if change == 0 || (!full_exit && change < mul_div(&env, nav, r.drift_bps as i128, BPS)) {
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

    pub fn execute(env: Env, id: u64, note: BytesN<32>) {
        let c = config(&env);
        c.strategist.require_auth();
        let r = rules(&env);
        let mut p = proposal(&env, id);
        if p.status == Status::Vetoed || p.status == Status::Executed {
            panic_with_error!(&env, Error::BadStatus);
        }
        if p.adds_risk && p.status != Status::Approved {
            panic_with_error!(&env, Error::NotApproved);
        }
        if p.adds_risk && between_rounds(&env) {
            panic_with_error!(&env, Error::Locked);
        }
        if p.adds_risk && paused(&env) {
            panic_with_error!(&env, Error::Paused);
        }
        if env.ledger().timestamp() > p.expires {
            panic_with_error!(&env, Error::Expired);
        }
        let nav = nav_of(&env, &c, &r);
        let (live_target, price, _) = target_of(&env, &c, &r, &p.symbol, nav);
        // A risk-reducing trade is never held back by a price move.
        if p.adds_risk && (price - p.price).abs() > mul_div(&env, p.price, r.price_band_bps as i128, BPS) {
            panic_with_error!(&env, Error::PriceMoved);
        }
        let held = units(&env, &p.symbol);
        if p.adds_risk {
            // Never exceed what was approved, what the rules allow now, or
            // what the idle dollars can pay for above the buffer.
            let goal = p.target.min(live_target);
            let spare = free(&env, &c) - mul_div(&env, nav, r.buffer_bps as i128, BPS);
            let overhead = BPS + r.margin_bps as i128 + r.slippage_bps as i128;
            let affordable = mul_div(&env, mul_div(&env, spare.max(0), BPS, overhead), PRICE, price);
            let add = (goal - held).min(affordable);
            if add <= 0 {
                panic_with_error!(&env, Error::NothingToDo);
            }
            increase(&env, &c, &r, &p.symbol, add, price);
        } else {
            let cut = held - p.target;
            if cut <= 0 {
                panic_with_error!(&env, Error::NothingToDo);
            }
            decrease(&env, &c, &r, &p.symbol, cut);
        }
        p.status = Status::Executed;
        save_proposal(&env, &p);
        seal(&env, symbol_short!("execute"), id, &p.symbol, &note);
    }

    /// Permissionless safety net for a thinning short after a price rise:
    /// top up margin from idle dollars, otherwise halve both legs.
    pub fn protect(env: Env, symbol: Symbol) {
        let c = config(&env);
        let r = rules(&env);
        let me = env.current_contract_address();
        let perp = PerpClient::new(&env, &c.perp);
        let pos = perp.position(&me, &symbol, &false);
        let price = price_of(&env, &c.oracle, &symbol, r.max_price_age);
        let notional = value(&env, pos.size, price);
        if pos.size == 0 || pos.equity >= mul_div(&env, notional, r.min_margin_bps as i128, BPS) {
            panic_with_error!(&env, Error::Healthy);
        }
        let need = mul_div(&env, notional, r.margin_bps as i128, BPS) - pos.equity;
        let kind = if free(&env, &c) >= need {
            allow_transfer(&env, &c.usd, &c.perp, need);
            perp.add_margin(&me, &symbol, &false, &need);
            symbol_short!("topup")
        } else {
            let held = units(&env, &symbol);
            decrease(&env, &c, &r, &symbol, (held + 1) / 2);
            symbol_short!("delever")
        };
        seal(&env, kind, 0, &symbol, &BytesN::from_array(&env, &[0; 32]));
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
        let me = env.current_contract_address();
        let perp = PerpClient::new(&env, &c.perp);
        let nav = nav_of(&env, &c, &r);
        let total = supply(&env);
        let mut views = Vec::new(&env);
        for s in markets(&env).iter() {
            let held = units(&env, &s);
            let pos = perp.position(&me, &s, &false);
            let (target, price, rate_bps) = target_of(&env, &c, &r, &s, nav);
            views.push_back(MarketView {
                weight_bps: env.storage().instance().get(&Key::Weight(s.clone())).unwrap(),
                symbol: s,
                units: held,
                price,
                spot_value: value(&env, held, price),
                perp_size: pos.size,
                perp_equity: pos.equity,
                perp_pnl: pos.pnl,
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

