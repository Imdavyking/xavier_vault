use super::*;
use soroban_sdk::{map, symbol_short, testutils::Ledger};

const NOW: u64 = 1_800_000_000;

/// Reflector: 14 decimals, seconds.
#[contract]
struct Reflector;

#[contractimpl]
impl Reflector {
    pub fn set(env: Env, price: i128, timestamp: u64) {
        env.storage().instance().set(&0u32, &PriceData { price, timestamp });
    }
    pub fn decimals(_env: Env) -> u32 {
        14
    }
    pub fn lastprice(env: Env, _asset: Asset) -> Option<PriceData> {
        env.storage().instance().get(&0u32)
    }
}

/// RedStone: 8 decimals, milliseconds. Panics for a feed it does not have.
#[contract]
struct Adapter;

#[contractimpl]
impl Adapter {
    pub fn set(env: Env, dollars: u32, timestamp: u64) {
        let price = U256::from_u128(&env, dollars as u128 * 100_000_000);
        let data = RedStonePrice { price, package_timestamp: timestamp * 1_000, write_timestamp: timestamp * 1_000 };
        env.storage().instance().set(&0u32, &data);
    }
    pub fn read_price_data_for_feed(env: Env, _feed_id: String) -> RedStonePrice {
        env.storage().instance().get(&0u32).unwrap()
    }
}

const DOLLAR: i128 = 100_000_000_000_000;

fn setup() -> (Env, PriceFeedClient<'static>, ReflectorClient<'static>, AdapterClient<'static>) {
    let env = Env::default();
    env.ledger().set_timestamp(NOW);
    let reflector = env.register(Reflector, ());
    let redstone = env.register(Adapter, ());
    let config = Config {
        reflector: reflector.clone(),
        redstone: redstone.clone(),
        feeds: map![&env, (symbol_short!("BTC"), String::from_str(&env, "BTC"))],
        reflector_max_age: 900,
        redstone_max_age: 93_600,
        max_gap_bps: 200,
    };
    let feed = env.register(PriceFeed, (config,));
    (
        env.clone(),
        PriceFeedClient::new(&env, &feed),
        ReflectorClient::new(&env, &reflector),
        AdapterClient::new(&env, &redstone),
    )
}

fn btc() -> Asset {
    Asset::Other(symbol_short!("BTC"))
}

#[test]
fn returns_reflector_only_when_redstone_agrees() {
    let (_, feed, reflector, redstone) = setup();
    reflector.set(&(10_000 * DOLLAR), &(NOW - 60));
    redstone.set(&10_200, &(NOW - 3_600));
    let p = feed.lastprice(&btc()).unwrap();
    assert_eq!((p.price, p.timestamp), (10_000 * DOLLAR, NOW - 60));

    redstone.set(&10_201, &NOW);
    assert_eq!(feed.lastprice(&btc()), None);
    redstone.set(&9_799, &NOW);
    assert_eq!(feed.lastprice(&btc()), None);
}

#[test]
fn one_oracle_alone_gives_no_price() {
    let (_, feed, reflector, redstone) = setup();
    assert_eq!(feed.lastprice(&btc()), None);
    reflector.set(&(10_000 * DOLLAR), &NOW);
    assert_eq!(feed.lastprice(&btc()), None, "RedStone fails");

    let (_, other, _, adapter) = setup();
    adapter.set(&10_000, &NOW);
    assert_eq!(other.lastprice(&btc()), None, "Reflector has nothing");
    redstone.set(&10_000, &NOW);
    assert!(feed.lastprice(&btc()).is_some());
}

#[test]
fn stale_or_unlisted_prices_are_refused() {
    let (_, feed, reflector, redstone) = setup();
    reflector.set(&(10_000 * DOLLAR), &(NOW - 901));
    redstone.set(&10_000, &NOW);
    assert_eq!(feed.lastprice(&btc()), None);

    reflector.set(&(10_000 * DOLLAR), &NOW);
    redstone.set(&10_000, &(NOW - 93_601));
    assert_eq!(feed.lastprice(&btc()), None);

    redstone.set(&10_000, &NOW);
    assert_eq!(feed.lastprice(&Asset::Other(symbol_short!("SOL"))), None);
}
