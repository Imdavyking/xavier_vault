#![no_std]
//! SEP-40 price feed over two independent oracles, Reflector and RedStone.
//! Nothing can be published to it. A price is returned only when both oracles
//! have a fresh value and they agree; otherwise there is no price.

use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, panic_with_error, Address, Env, Map, String,
    Symbol, U256,
};
use xavier_common::{Asset, OracleClient, PriceData, BPS, TTL_MAX, TTL_MIN};

/// RedStone prices have 8 decimals; this feed has 14.
const REDSTONE_SCALE: i128 = 1_000_000;

#[contracttype]
enum Key {
    Config,
}

#[contracttype]
#[derive(Clone)]
pub struct Config {
    /// A SEP-40 oracle. Its price is the one returned.
    pub reflector: Address,
    /// RedStone's multi-feed adapter, which the price is checked against.
    pub redstone: Address,
    /// The RedStone feed for each listed asset.
    pub feeds: Map<Symbol, String>,
    pub reflector_max_age: u64,
    /// RedStone writes on a price move or a slow heartbeat, so this is longer.
    pub redstone_max_age: u64,
    /// Largest gap allowed between the two.
    pub max_gap_bps: u32,
}

#[contracttype]
#[derive(Clone)]
pub struct RedStonePrice {
    pub price: U256,
    /// Milliseconds.
    pub package_timestamp: u64,
    pub write_timestamp: u64,
}

#[contractclient(name = "RedStoneClient")]
pub trait RedStone {
    fn read_price_data_for_feed(env: Env, feed_id: String) -> RedStonePrice;
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadConfig = 1,
}

#[contract]
pub struct PriceFeed;

#[contractimpl]
impl PriceFeed {
    pub fn __constructor(env: Env, config: Config) {
        if config.reflector == config.redstone
            || config.reflector_max_age == 0
            || config.redstone_max_age == 0
            || config.max_gap_bps == 0
            || config.max_gap_bps > 1_000
        {
            panic_with_error!(&env, Error::BadConfig);
        }
        env.storage().instance().set(&Key::Config, &config);
    }

    pub fn decimals(_env: Env) -> u32 {
        14
    }

    pub fn get_config(env: Env) -> Config {
        env.storage().instance().get(&Key::Config).unwrap()
    }

    /// Reflector's price and timestamp, or `None` if either oracle is missing,
    /// failing or stale, or the two disagree.
    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        env.storage().instance().extend_ttl(TTL_MIN, TTL_MAX);
        let c = Self::get_config(env.clone());
        let Asset::Other(symbol) = asset.clone() else { return None };
        let feed_id = c.feeds.get(symbol)?;
        let now = env.ledger().timestamp();

        let reflector = OracleClient::new(&env, &c.reflector);
        let Ok(Ok(Some(data))) = reflector.try_lastprice(&asset) else { return None };
        let Ok(Ok(decimals)) = reflector.try_decimals() else { return None };
        if data.price <= 0 || now.saturating_sub(data.timestamp) > c.reflector_max_age {
            return None;
        }
        let scale = 10i128.checked_pow(decimals.abs_diff(14))?;
        let price = if decimals <= 14 { data.price.checked_mul(scale)? } else { data.price / scale };

        let Ok(Ok(other)) = RedStoneClient::new(&env, &c.redstone).try_read_price_data_for_feed(&feed_id) else {
            return None;
        };
        if now.saturating_sub(other.package_timestamp / 1_000) > c.redstone_max_age {
            return None;
        }
        let check = i128::try_from(other.price.to_u128()?).ok()?.checked_mul(REDSTONE_SCALE)?;
        if price <= 0 || check <= 0 {
            return None;
        }
        let gap = price.abs_diff(check).checked_mul(BPS as u128)?;
        if gap > (price as u128).checked_mul(c.max_gap_bps as u128)? {
            return None;
        }
        Some(PriceData { price, timestamp: data.timestamp })
    }
}

#[cfg(test)]
mod test;
