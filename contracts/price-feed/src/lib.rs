#![no_std]
//! SEP-40 price feed. Each asset is either published by an authorised key or
//! read from an upstream SEP-40 oracle. Upstream routes are fixed at
//! deployment, so the publisher cannot override them.

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, panic_with_error, Address, Env, Map};
use xavier_common::{Asset, OracleClient, PriceData, TTL_MAX, TTL_MIN};

#[contracttype]
enum Key {
    Publisher,
    Source(Asset),
    Price(Asset),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadPrice = 1,
    Routed = 2,
}

#[contract]
pub struct PriceFeed;

#[contractimpl]
impl PriceFeed {
    pub fn __constructor(env: Env, publisher: Address, sources: Map<Asset, Address>) {
        env.storage().instance().set(&Key::Publisher, &publisher);
        for (asset, oracle) in sources.iter() {
            env.storage().instance().set(&Key::Source(asset), &oracle);
        }
    }

    pub fn set_price(env: Env, asset: Asset, price: i128) {
        let publisher: Address = env.storage().instance().get(&Key::Publisher).unwrap();
        publisher.require_auth();
        if env.storage().instance().has(&Key::Source(asset.clone())) {
            panic_with_error!(&env, Error::Routed);
        }
        if price <= 0 {
            panic_with_error!(&env, Error::BadPrice);
        }
        let data = PriceData { price, timestamp: env.ledger().timestamp() };
        let key = Key::Price(asset);
        env.storage().persistent().set(&key, &data);
        env.storage().persistent().extend_ttl(&key, TTL_MIN, TTL_MAX);
        env.storage().instance().extend_ttl(TTL_MIN, TTL_MAX);
    }

    /// The upstream oracle for an asset, if it is not published here.
    pub fn source(env: Env, asset: Asset) -> Option<Address> {
        env.storage().instance().get(&Key::Source(asset))
    }

    pub fn decimals(_env: Env) -> u32 {
        14
    }

    /// Upstream prices keep their own timestamp, so callers' staleness checks apply.
    pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        let source: Option<Address> = env.storage().instance().get(&Key::Source(asset.clone()));
        let Some(source) = source else {
            return env.storage().persistent().get(&Key::Price(asset));
        };
        let upstream = OracleClient::new(&env, &source);
        let data = upstream.lastprice(&asset)?;
        let decimals = upstream.decimals();
        let price = if decimals <= 14 {
            data.price * 10i128.pow(14 - decimals)
        } else {
            data.price / 10i128.pow(decimals - 14)
        };
        Some(PriceData { price, timestamp: data.timestamp })
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::{map, symbol_short, testutils::Address as _};

    #[contract]
    struct Upstream;

    #[contractimpl]
    impl Upstream {
        pub fn decimals(_env: Env) -> u32 {
            7
        }
        pub fn lastprice(_env: Env, _asset: Asset) -> Option<PriceData> {
            Some(PriceData { price: 4_400 * 10_000_000, timestamp: 123 })
        }
    }

    #[test]
    fn routed_assets_come_from_upstream_and_cannot_be_overridden() {
        let env = Env::default();
        env.mock_all_auths();
        let gold = Asset::Other(symbol_short!("XAU"));
        let stock = Asset::Other(symbol_short!("SPY"));
        let upstream = env.register(Upstream, ());
        let id = env.register(PriceFeed, (Address::generate(&env), map![&env, (gold.clone(), upstream)]));
        let feed = PriceFeedClient::new(&env, &id);

        let p = feed.lastprice(&gold).unwrap();
        assert_eq!((p.price, p.timestamp), (4_400 * 100_000_000_000_000, 123));
        assert!(feed.try_set_price(&gold, &1).is_err());
        feed.set_price(&stock, &5);
        assert_eq!(feed.lastprice(&stock).unwrap().price, 5);
    }
}
