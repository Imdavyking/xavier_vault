#![no_std]
//! SEP-40 price feed over three independent oracles: Reflector, RedStone and Chainlink.
//! Nothing can be published to it. A price is returned only when at least two
//! oracles have a fresh value and they agree; otherwise there is no price.

use soroban_sdk::{
    contract, contractclient, contracterror, contractimpl, contracttype, panic_with_error, Address, BytesN, Env, Map,
    String, Symbol, Vec, I256, U256,
};
use xavier_common::{Asset, OracleClient, PriceData, BPS, TTL_MAX, TTL_MIN};

const DECIMALS: u32 = 14;
/// RedStone prices have 8 decimals; this feed has 14.
const REDSTONE_SCALE: i128 = 1_000_000;

#[contracttype]
enum Key {
    Config,
}

#[contracttype]
#[derive(Clone)]
pub struct Config {
    /// A SEP-40 oracle.
    pub reflector: Address,
    /// RedStone's multi-feed adapter.
    pub redstone: Address,
    /// The RedStone feed for each listed asset.
    pub feeds: Map<Symbol, String>,
    pub reflector_max_age: u64,
    /// RedStone writes on a price move or a slow heartbeat, so this is longer.
    pub redstone_max_age: u64,
    /// Largest gap allowed between two oracles that are said to agree.
    pub max_gap_bps: u32,
    /// Chainlink's data feeds proxy, which serves every feed.
    pub chainlink: Address,
    /// The Chainlink data id for each listed asset.
    pub chainlink_feeds: Map<Symbol, BytesN<32>>,
    /// Chainlink also writes on a price move or a daily heartbeat.
    pub chainlink_max_age: u64,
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

#[contracttype]
#[derive(Clone)]
pub struct Round {
    pub round_id: u64,
    pub answer: I256,
    pub timestamp: u64,
}

#[contractclient(name = "ChainlinkClient")]
pub trait Chainlink {
    fn latest_round(env: Env, data_id: BytesN<32>, decimals: u32) -> Round;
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
            || config.chainlink == config.reflector
            || config.chainlink == config.redstone
            || config.chainlink_max_age == 0
            || config.max_gap_bps == 0
            || config.max_gap_bps > 1_000
        {
            panic_with_error!(&env, Error::BadConfig);
        }
        env.storage().instance().set(&Key::Config, &config);
    }

    pub fn decimals(_env: Env) -> u32 {
        DECIMALS
    }

    pub fn get_config(env: Env) -> Config {
        env.storage().instance().get(&Key::Config).unwrap()
    }

    /// The price each oracle has that is present, positive and fresh.
    pub fn sources(env: Env, asset: Asset) -> Vec<i128> {
        let c = Self::get_config(env.clone());
        let mut found = Vec::new(&env);
        let Asset::Other(symbol) = asset else { return found };
        let redstone = c.feeds.get(symbol.clone());
        let chainlink = c.chainlink_feeds.get(symbol.clone());
        if redstone.is_none() && chainlink.is_none() {
            return found;
        }
        let prices = [
            reflector_price(&env, &c, &Asset::Other(symbol)),
            redstone.and_then(|id| redstone_price(&env, &c, &id)),
            chainlink.and_then(|id| chainlink_price(&env, &c, &id)),
        ];
        for price in prices.into_iter().flatten().filter(|p| *p > 0) {
            found.push_back(price);
        }
        found
    }

    /// The median of three oracles, or the average of two that agree. `None` if no
    /// two fresh oracles agree. Each oracle's age is checked here, so the price is
    /// stamped with the current time.
    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        env.storage().instance().extend_ttl(TTL_MIN, TTL_MAX);
        let max_gap = Self::get_config(env.clone()).max_gap_bps;
        let found = Self::sources(env.clone(), asset);
        let mut p = [0i128; 3];
        for (i, price) in found.iter().enumerate() {
            p[i] = price;
        }
        let n = found.len() as usize;
        p[..n].sort_unstable();
        let agree = |low: i128, high: i128| match (
            ((high - low) as u128).checked_mul(BPS as u128),
            (low as u128).checked_mul(max_gap as u128),
        ) {
            (Some(gap), Some(limit)) => gap <= limit,
            _ => false,
        };
        let price = match n {
            3 if agree(p[0], p[1]) || agree(p[1], p[2]) => p[1],
            2 if agree(p[0], p[1]) => p[0] + (p[1] - p[0]) / 2,
            _ => return None,
        };
        Some(PriceData { price, timestamp: env.ledger().timestamp() })
    }
}

fn fresh(env: &Env, timestamp: u64, max_age: u64) -> bool {
    env.ledger().timestamp().saturating_sub(timestamp) <= max_age
}

fn reflector_price(env: &Env, c: &Config, asset: &Asset) -> Option<i128> {
    let oracle = OracleClient::new(env, &c.reflector);
    let Ok(Ok(Some(data))) = oracle.try_lastprice(asset) else { return None };
    let Ok(Ok(decimals)) = oracle.try_decimals() else { return None };
    if !fresh(env, data.timestamp, c.reflector_max_age) {
        return None;
    }
    let scale = 10i128.checked_pow(decimals.abs_diff(DECIMALS))?;
    if decimals <= DECIMALS {
        data.price.checked_mul(scale)
    } else {
        Some(data.price / scale)
    }
}

fn redstone_price(env: &Env, c: &Config, feed_id: &String) -> Option<i128> {
    let Ok(Ok(data)) = RedStoneClient::new(env, &c.redstone).try_read_price_data_for_feed(feed_id) else {
        return None;
    };
    if !fresh(env, data.package_timestamp / 1_000, c.redstone_max_age) {
        return None;
    }
    i128::try_from(data.price.to_u128()?).ok()?.checked_mul(REDSTONE_SCALE)
}

fn chainlink_price(env: &Env, c: &Config, data_id: &BytesN<32>) -> Option<i128> {
    let proxy = ChainlinkClient::new(env, &c.chainlink);
    let Ok(Ok(round)) = proxy.try_latest_round(data_id, &DECIMALS) else { return None };
    if !fresh(env, round.timestamp, c.chainlink_max_age) {
        return None;
    }
    round.answer.to_i128()
}

#[cfg(test)]
mod test;
