#![no_std]
//! Isolated-margin perpetual market for assets that have no Stellar perp venue
//! yet (gold, equities). A liquidity pool is the counterparty. Funding follows
//! open-interest skew: the crowded side pays.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token::TokenClient, Address,
    Env, Symbol,
};
use xavier_common::{mul_div, price_of, value, PositionView, BPS, PRICE, TTL_MAX, TTL_MIN, YEAR};

#[contracttype]
enum Key {
    Config,
    Market(Symbol),
    Position(Address, Symbol, bool),
}

#[contracttype]
#[derive(Clone)]
pub struct Config {
    pub admin: Address,
    pub usd: Address,
    pub oracle: Address,
    pub fee_bps: u32,
    pub maint_bps: u32,
    pub max_leverage: u32,
    pub max_age: u64,
}

#[contracttype]
#[derive(Clone)]
pub struct Market {
    pub long_size: i128,
    pub short_size: i128,
    /// Cumulative funding in price units (USD per asset unit).
    pub funding_index: i128,
    pub last_accrual: u64,
    pub base_bps: i128,
    pub slope_bps: i128,
    pub cap_bps: i128,
}

#[contracttype]
#[derive(Clone)]
pub struct Position {
    pub size: i128,
    pub entry_value: i128,
    pub margin: i128,
    pub index: i128,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    UnknownMarket = 1,
    BadAmount = 2,
    Undercollateralised = 3,
    NoPosition = 4,
    Healthy = 5,
}

#[contractevent]
pub struct Trade {
    #[topic]
    pub owner: Address,
    #[topic]
    pub symbol: Symbol,
    pub is_long: bool,
    pub size_delta: i128,
    pub price: i128,
}

#[contract]
pub struct PerpMarket;

fn config(env: &Env) -> Config {
    env.storage().instance().extend_ttl(TTL_MIN, TTL_MAX);
    env.storage().instance().get(&Key::Config).unwrap()
}

fn market(env: &Env, symbol: &Symbol) -> Market {
    match env.storage().persistent().get(&Key::Market(symbol.clone())) {
        Some(m) => m,
        None => panic_with_error!(env, Error::UnknownMarket),
    }
}

fn save_market(env: &Env, symbol: &Symbol, m: &Market) {
    let key = Key::Market(symbol.clone());
    env.storage().persistent().set(&key, m);
    env.storage().persistent().extend_ttl(&key, TTL_MIN, TTL_MAX);
}

fn rate_of(m: &Market) -> i128 {
    let total = m.long_size + m.short_size;
    if total == 0 {
        return 0;
    }
    let rate = m.base_bps + m.slope_bps * (m.long_size - m.short_size) / total;
    rate.clamp(-m.cap_bps, m.cap_bps)
}

/// Brings the funding index up to the current ledger time.
fn accrued(env: &Env, symbol: &Symbol, c: &Config) -> (Market, i128) {
    let mut m = market(env, symbol);
    let price = price_of(env, &c.oracle, symbol, c.max_age);
    let now = env.ledger().timestamp();
    let dt = now.saturating_sub(m.last_accrual) as i128;
    m.funding_index += mul_div(env, price * rate_of(&m), dt, BPS * YEAR);
    m.last_accrual = now;
    (m, price)
}

fn load(env: &Env, key: &Key) -> Position {
    env.storage()
        .persistent()
        .get(key)
        .unwrap_or(Position { size: 0, entry_value: 0, margin: 0, index: 0 })
}

fn store(env: &Env, key: &Key, p: &Position) {
    if p.size == 0 {
        env.storage().persistent().remove(key);
    } else {
        env.storage().persistent().set(key, p);
        env.storage().persistent().extend_ttl(key, TTL_MIN, TTL_MAX);
    }
}

fn settle(env: &Env, p: &mut Position, index: i128, is_long: bool) {
    let owed = mul_div(env, p.size, index - p.index, PRICE);
    p.margin += if is_long { -owed } else { owed };
    p.index = index;
}

fn pnl(env: &Env, p: &Position, price: i128, is_long: bool) -> i128 {
    let now = value(env, p.size, price);
    if is_long {
        now - p.entry_value
    } else {
        p.entry_value - now
    }
}

#[contractimpl]
impl PerpMarket {
    #[allow(clippy::too_many_arguments)]
    pub fn __constructor(
        env: Env,
        admin: Address,
        usd: Address,
        oracle: Address,
        fee_bps: u32,
        maint_bps: u32,
        max_leverage: u32,
        max_age: u64,
    ) {
        let c = Config { admin, usd, oracle, fee_bps, maint_bps, max_leverage, max_age };
        env.storage().instance().set(&Key::Config, &c);
    }

    pub fn add_market(env: Env, symbol: Symbol, base_bps: i128, slope_bps: i128, cap_bps: i128) {
        config(&env).admin.require_auth();
        let m = Market {
            long_size: 0,
            short_size: 0,
            funding_index: 0,
            last_accrual: env.ledger().timestamp(),
            base_bps,
            slope_bps,
            cap_bps,
        };
        save_market(&env, &symbol, &m);
    }

    /// Adds counterparty liquidity to the pool.
    pub fn fund(env: Env, from: Address, amount: i128) {
        from.require_auth();
        if amount <= 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        TokenClient::new(&env, &config(&env).usd).transfer(&from, &env.current_contract_address(), &amount);
    }

    pub fn open(env: Env, owner: Address, symbol: Symbol, is_long: bool, size: i128, margin: i128) {
        owner.require_auth();
        if size <= 0 || margin < 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        let c = config(&env);
        let (mut m, price) = accrued(&env, &symbol, &c);
        let key = Key::Position(owner.clone(), symbol.clone(), is_long);
        let mut p = load(&env, &key);
        settle(&env, &mut p, m.funding_index, is_long);

        if margin > 0 {
            TokenClient::new(&env, &c.usd).transfer(&owner, &env.current_contract_address(), &margin);
        }
        let notional = value(&env, size, price);
        p.margin += margin - mul_div(&env, notional, c.fee_bps as i128, BPS);
        p.size += size;
        p.entry_value += notional;

        let equity = p.margin + pnl(&env, &p, price, is_long);
        if equity * (c.max_leverage as i128) < value(&env, p.size, price) {
            panic_with_error!(&env, Error::Undercollateralised);
        }
        if is_long {
            m.long_size += size;
        } else {
            m.short_size += size;
        }
        save_market(&env, &symbol, &m);
        store(&env, &key, &p);
        Trade { owner, symbol, is_long, size_delta: size, price }.publish(&env);
    }

    /// Closes `size` and returns the dollars paid back to the owner.
    pub fn close(env: Env, owner: Address, symbol: Symbol, is_long: bool, size: i128) -> i128 {
        owner.require_auth();
        let c = config(&env);
        let (mut m, price) = accrued(&env, &symbol, &c);
        let key = Key::Position(owner.clone(), symbol.clone(), is_long);
        let mut p = load(&env, &key);
        if size <= 0 || size > p.size {
            panic_with_error!(&env, Error::NoPosition);
        }
        settle(&env, &mut p, m.funding_index, is_long);

        let margin_part = mul_div(&env, p.margin, size, p.size);
        let entry_part = mul_div(&env, p.entry_value, size, p.size);
        let exit = value(&env, size, price);
        let gain = if is_long { exit - entry_part } else { entry_part - exit };
        let fee = mul_div(&env, exit, c.fee_bps as i128, BPS);
        let payout = (margin_part + gain - fee).max(0);

        p.size -= size;
        p.margin -= margin_part;
        p.entry_value -= entry_part;
        if is_long {
            m.long_size -= size;
        } else {
            m.short_size -= size;
        }
        save_market(&env, &symbol, &m);
        store(&env, &key, &p);
        if payout > 0 {
            TokenClient::new(&env, &c.usd).transfer(&env.current_contract_address(), &owner, &payout);
        }
        Trade { owner, symbol, is_long, size_delta: -size, price }.publish(&env);
        payout
    }

    pub fn add_margin(env: Env, owner: Address, symbol: Symbol, is_long: bool, amount: i128) {
        owner.require_auth();
        let c = config(&env);
        let key = Key::Position(owner.clone(), symbol.clone(), is_long);
        let mut p = load(&env, &key);
        if p.size == 0 || amount <= 0 {
            panic_with_error!(&env, Error::NoPosition);
        }
        TokenClient::new(&env, &c.usd).transfer(&owner, &env.current_contract_address(), &amount);
        p.margin += amount;
        store(&env, &key, &p);
    }

    /// Anyone may close a position below maintenance margin. The caller earns
    /// a tenth of what is left; the pool keeps the rest.
    pub fn liquidate(env: Env, liquidator: Address, owner: Address, symbol: Symbol, is_long: bool) {
        liquidator.require_auth();
        let c = config(&env);
        let (mut m, price) = accrued(&env, &symbol, &c);
        let key = Key::Position(owner, symbol.clone(), is_long);
        let mut p = load(&env, &key);
        if p.size == 0 {
            panic_with_error!(&env, Error::NoPosition);
        }
        settle(&env, &mut p, m.funding_index, is_long);
        let equity = p.margin + pnl(&env, &p, price, is_long);
        if equity >= mul_div(&env, value(&env, p.size, price), c.maint_bps as i128, BPS) {
            panic_with_error!(&env, Error::Healthy);
        }
        if is_long {
            m.long_size -= p.size;
        } else {
            m.short_size -= p.size;
        }
        save_market(&env, &symbol, &m);
        env.storage().persistent().remove(&key);
        if equity > 0 {
            TokenClient::new(&env, &c.usd).transfer(&env.current_contract_address(), &liquidator, &(equity / 10));
        }
    }

    /// Permissionless funding checkpoint.
    pub fn accrue(env: Env, symbol: Symbol) {
        let c = config(&env);
        let (m, _) = accrued(&env, &symbol, &c);
        save_market(&env, &symbol, &m);
    }

    pub fn position(env: Env, owner: Address, symbol: Symbol, is_long: bool) -> PositionView {
        let c = config(&env);
        let mut p = load(&env, &Key::Position(owner, symbol.clone(), is_long));
        if p.size == 0 {
            return PositionView { size: 0, entry_value: 0, margin: 0, pnl: 0, equity: 0 };
        }
        let (m, price) = accrued(&env, &symbol, &c);
        settle(&env, &mut p, m.funding_index, is_long);
        let gain = pnl(&env, &p, price, is_long);
        PositionView { size: p.size, entry_value: p.entry_value, margin: p.margin, pnl: gain, equity: p.margin + gain }
    }

    pub fn funding_rate(env: Env, symbol: Symbol) -> i128 {
        rate_of(&market(&env, &symbol))
    }

    pub fn market_info(env: Env, symbol: Symbol) -> Market {
        market(&env, &symbol)
    }

    pub fn fee_bps(env: Env) -> u32 {
        config(&env).fee_bps
    }
}
