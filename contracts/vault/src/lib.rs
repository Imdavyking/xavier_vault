#![no_std]
//! Xavier vault. Takes a settlement dollar, issues xvUSD, and holds each
//! tokenized asset against a short of the same size on Noether.
//!
//! Positions stay open while funding is worth it. Deposits are open at any time.
//! Plain withdrawals need every position closed; otherwise `withdraw_early`
//! unwinds the leaver's share.
//!
//! Position sizes come only from the on-chain rules. The strategist picks when
//! to sync a market; it cannot pick how much. Any trade that adds risk needs
//! the Sentinel's approval, and every step is sealed into a hash chain.
//!
//! Testnet only: Noether takes its own USDC. The vault swaps it one for one with
//! a reserve. On close, a loss moves to the reserve owner's buffer, a profit is
//! paid from it, and anything the buffer cannot cover is recorded as owed.

mod noether;
mod records;
mod sizing;
mod storage;
mod trade;
mod types;
#[cfg(test)]
mod test;

pub use noether::{NoetherLeg, Position, PriceAttestation};
pub use types::*;
use records::*;
use sizing::*;
use storage::*;
use trade::*;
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
/// sha256 of "Test SDF Network ; September 2015".
pub(crate) const TESTNET_NETWORK_ID: [u8; 32] = [
    0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd, 0x44,
    0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec, 0xd4, 0x72,
];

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

#[contract]
pub struct Vault;

#[contractimpl]
impl Vault {
    pub fn __constructor(env: Env, config: Config, rules: Rules) {
        check_rules(&env, &rules);
        if config.reserve == config.usd {
            panic_with_error!(&env, Error::BadRules);
        }
        env.storage().instance().set(&Key::Config, &config);
        env.storage().instance().set(&Key::Rules, &rules);
        Base::set_metadata(&env, 7, String::from_str(&env, "Xavier xvUSD"), String::from_str(&env, "xvUSD"));
    }

    /// Adds Noether USDC to the reserve. No shares are minted: this is not a deposit.
    pub fn fund_reserve(env: Env, from: Address, amount: i128) {
        require_testnet(&env);
        from.require_auth();
        if amount <= 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        TokenClient::new(&env, &config(&env).reserve).transfer(&from, &env.current_contract_address(), &amount);
    }

    pub fn testnet_reserve(env: Env) -> i128 {
        require_testnet(&env);
        TokenClient::new(&env, &config(&env).reserve).balance(&env.current_contract_address())
    }

    /// Not while a short is open: the reserve backs its margin top-ups.
    pub fn withdraw_reserve(env: Env, amount: i128) {
        require_testnet(&env);
        let c = config(&env);
        c.admin.require_auth();
        if amount <= 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        require_closed(&env);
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
        require_testnet(&env);
        get(&env, &Key::Buffer)
    }

    pub fn testnet_owed(env: Env) -> i128 {
        require_testnet(&env);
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
        // Priced on everything held, so joining while positions are open neither dilutes nor gifts holders.
        let (_, nav) = navs(&env, &c, &r);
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
        require_closed(&env);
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

    /// Leaves while positions are open: unwinds the caller's share of every open pair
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

    /// Closes one pair without a proposal. Only the strategist, Sentinel or admin;
    /// everyone else leaves with `withdraw_early`.
    pub fn close(env: Env, caller: Address, symbol: Symbol, acceptable_price: i128, att: PriceAttestation) {
        let c = config(&env);
        caller.require_auth();
        if caller != c.strategist && caller != c.sentinel && caller != c.admin {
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
        let (nav, deposit_nav) = navs(&env, &c, &r);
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
            deposit_price: mul_div(&env, deposit_nav + VIRTUAL, 10_000_000, total + VIRTUAL),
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
