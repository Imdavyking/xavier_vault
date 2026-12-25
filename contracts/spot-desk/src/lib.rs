#![no_std]
//! Oracle-priced swap desk between the settlement dollar and tokenized assets.
//! It quotes from inventory, so spot fills have a known price and fee.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, token::TokenClient, Address, Env, Symbol,
};
use xavier_common::{mul_div, mul_div_up, price_of, value, BPS, PRICE, TTL_MAX, TTL_MIN};

#[contracttype]
enum Key {
    Config,
    Token(Symbol),
}

#[contracttype]
#[derive(Clone)]
pub struct Config {
    pub admin: Address,
    pub usd: Address,
    pub oracle: Address,
    pub fee_bps: u32,
    pub max_age: u64,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    UnknownAsset = 1,
    BadAmount = 2,
    Slippage = 3,
}

#[contract]
pub struct SpotDesk;

fn config(env: &Env) -> Config {
    env.storage().instance().extend_ttl(TTL_MIN, TTL_MAX);
    env.storage().instance().get(&Key::Config).unwrap()
}

#[contractimpl]
impl SpotDesk {
    pub fn __constructor(env: Env, admin: Address, usd: Address, oracle: Address, fee_bps: u32, max_age: u64) {
        env.storage().instance().set(&Key::Config, &Config { admin, usd, oracle, fee_bps, max_age });
    }

    pub fn list(env: Env, symbol: Symbol, token: Address) {
        config(&env).admin.require_auth();
        env.storage().instance().set(&Key::Token(symbol), &token);
    }

    pub fn token(env: Env, symbol: Symbol) -> Address {
        match env.storage().instance().get(&Key::Token(symbol)) {
            Some(t) => t,
            None => panic_with_error!(&env, Error::UnknownAsset),
        }
    }

    /// Cost of buying `units`, fee included, rounded up.
    pub fn quote_buy(env: Env, symbol: Symbol, units: i128) -> i128 {
        let c = config(&env);
        let price = price_of(&env, &c.oracle, &symbol, c.max_age);
        let gross = mul_div_up(&env, units, price, PRICE);
        mul_div_up(&env, gross, BPS + c.fee_bps as i128, BPS)
    }

    /// Proceeds of selling `units`, net of fee, rounded down.
    pub fn quote_sell(env: Env, symbol: Symbol, units: i128) -> i128 {
        let c = config(&env);
        let price = price_of(&env, &c.oracle, &symbol, c.max_age);
        mul_div(&env, value(&env, units, price), BPS - c.fee_bps as i128, BPS)
    }

    pub fn buy(env: Env, trader: Address, symbol: Symbol, units: i128, max_usd: i128) -> i128 {
        trader.require_auth();
        if units <= 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        let cost = Self::quote_buy(env.clone(), symbol.clone(), units);
        if cost > max_usd {
            panic_with_error!(&env, Error::Slippage);
        }
        let desk = env.current_contract_address();
        TokenClient::new(&env, &config(&env).usd).transfer(&trader, &desk, &cost);
        TokenClient::new(&env, &Self::token(env.clone(), symbol)).transfer(&desk, &trader, &units);
        cost
    }

    pub fn sell(env: Env, trader: Address, symbol: Symbol, units: i128, min_usd: i128) -> i128 {
        trader.require_auth();
        if units <= 0 {
            panic_with_error!(&env, Error::BadAmount);
        }
        let proceeds = Self::quote_sell(env.clone(), symbol.clone(), units);
        if proceeds < min_usd {
            panic_with_error!(&env, Error::Slippage);
        }
        let desk = env.current_contract_address();
        TokenClient::new(&env, &Self::token(env.clone(), symbol)).transfer(&trader, &desk, &units);
        TokenClient::new(&env, &config(&env).usd).transfer(&desk, &trader, &proceeds);
        proceeds
    }

    /// Admin removes inventory.
    pub fn withdraw(env: Env, token: Address, amount: i128) {
        let c = config(&env);
        c.admin.require_auth();
        TokenClient::new(&env, &token).transfer(&env.current_contract_address(), &c.admin, &amount);
    }
}
