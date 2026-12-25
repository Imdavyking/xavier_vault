#![no_std]
//! Types, client interfaces and math shared by every Xavier contract.
//! Token and USD amounts use 7 decimals. Prices use 14 decimals.

use soroban_sdk::{contractclient, contracterror, contracttype, panic_with_error, Address, Env, Symbol};

pub const PRICE: i128 = 100_000_000_000_000;
pub const BPS: i128 = 10_000;
pub const YEAR: i128 = 31_536_000;

pub const DAY_LEDGERS: u32 = 17_280;
pub const TTL_MIN: u32 = 30 * DAY_LEDGERS;
pub const TTL_MAX: u32 = 90 * DAY_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum CommonError {
    NoPrice = 901,
    StalePrice = 902,
    Math = 903,
}

/// SEP-40 asset identifier.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PositionView {
    pub size: i128,
    pub entry_value: i128,
    /// Margin with funding applied up to now.
    pub margin: i128,
    pub pnl: i128,
    pub equity: i128,
}

#[contractclient(name = "OracleClient")]
pub trait Oracle {
    fn decimals(env: Env) -> u32;
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
}

#[contractclient(name = "DeskClient")]
pub trait Desk {
    fn quote_buy(env: Env, symbol: Symbol, units: i128) -> i128;
    fn quote_sell(env: Env, symbol: Symbol, units: i128) -> i128;
    fn buy(env: Env, trader: Address, symbol: Symbol, units: i128, max_usd: i128) -> i128;
    fn sell(env: Env, trader: Address, symbol: Symbol, units: i128, min_usd: i128) -> i128;
    fn token(env: Env, symbol: Symbol) -> Address;
}

#[contractclient(name = "PerpClient")]
pub trait Perp {
    fn open(env: Env, owner: Address, symbol: Symbol, is_long: bool, size: i128, margin: i128);
    fn close(env: Env, owner: Address, symbol: Symbol, is_long: bool, size: i128) -> i128;
    fn add_margin(env: Env, owner: Address, symbol: Symbol, is_long: bool, amount: i128);
    fn position(env: Env, owner: Address, symbol: Symbol, is_long: bool) -> PositionView;
    /// Annualised rate in basis points. Positive means longs pay shorts.
    fn funding_rate(env: Env, symbol: Symbol) -> i128;
    fn fee_bps(env: Env) -> u32;
}

pub fn mul_div(env: &Env, a: i128, b: i128, c: i128) -> i128 {
    match a.checked_mul(b).and_then(|p| p.checked_div(c)) {
        Some(v) => v,
        None => panic_with_error!(env, CommonError::Math),
    }
}

pub fn mul_div_up(env: &Env, a: i128, b: i128, c: i128) -> i128 {
    let p = match a.checked_mul(b) {
        Some(p) => p,
        None => panic_with_error!(env, CommonError::Math),
    };
    mul_div(env, p + c - 1, 1, c)
}

/// USD value of `units` at `price`.
pub fn value(env: &Env, units: i128, price: i128) -> i128 {
    mul_div(env, units, price, PRICE)
}

/// Reads a fresh, positive price from a SEP-40 oracle, rescaled to 14 decimals.
pub fn price_of(env: &Env, oracle: &Address, symbol: &Symbol, max_age: u64) -> i128 {
    let client = OracleClient::new(env, oracle);
    let data = match client.lastprice(&Asset::Other(symbol.clone())) {
        Some(d) if d.price > 0 => d,
        _ => panic_with_error!(env, CommonError::NoPrice),
    };
    if env.ledger().timestamp().saturating_sub(data.timestamp) > max_age {
        panic_with_error!(env, CommonError::StalePrice);
    }
    let decimals = client.decimals();
    if decimals <= 14 {
        data.price * 10i128.pow(14 - decimals)
    } else {
        data.price / 10i128.pow(decimals - 14)
    }
}
