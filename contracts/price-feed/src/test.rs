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

/// Chainlink: the decimals asked for, seconds. Panics for a feed with no data.
#[contract]
struct Proxy;

#[contractimpl]
impl Proxy {
    pub fn set(env: Env, dollars: u32, timestamp: u64) {
        env.storage().instance().set(&0u32, &(dollars, timestamp));
    }
    pub fn latest_round(env: Env, _data_id: BytesN<32>, decimals: u32) -> Round {
        let (dollars, timestamp): (u32, u64) = env.storage().instance().get(&0u32).unwrap();
        let answer = I256::from_i128(&env, dollars as i128 * 10i128.pow(decimals));
        Round { round_id: 1, answer, timestamp }
    }
}

const DOLLAR: i128 = 100_000_000_000_000;

fn setup() -> (Env, PriceFeedClient<'static>, ReflectorClient<'static>, AdapterClient<'static>, ProxyClient<'static>) {
    let env = Env::default();
    env.ledger().set_timestamp(NOW);
    let reflector = env.register(Reflector, ());
    let redstone = env.register(Adapter, ());
    let chainlink = env.register(Proxy, ());
    let config = Config {
        reflector: reflector.clone(),
        redstone: redstone.clone(),
        feeds: map![&env, (symbol_short!("BTC"), String::from_str(&env, "BTC"))],
        reflector_max_age: 900,
        redstone_max_age: 93_600,
        max_gap_bps: 200,
        chainlink: chainlink.clone(),
        chainlink_feeds: map![&env, (symbol_short!("BTC"), BytesN::from_array(&env, &[1; 32]))],
        chainlink_max_age: 93_600,
    };
    let feed = env.register(PriceFeed, (config,));
    (
        env.clone(),
        PriceFeedClient::new(&env, &feed),
        ReflectorClient::new(&env, &reflector),
        AdapterClient::new(&env, &redstone),
        ProxyClient::new(&env, &chainlink),
    )
}

fn btc() -> Asset {
    Asset::Other(symbol_short!("BTC"))
}

#[test]
fn takes_the_median_and_ignores_one_outlier() {
    let (_, feed, reflector, redstone, chainlink) = setup();
    reflector.set(&(10_000 * DOLLAR), &NOW);
    redstone.set(&10_100, &(NOW - 3_600));
    chainlink.set(&10_050, &(NOW - 3_600));
    let p = feed.lastprice(&btc()).unwrap();
    assert_eq!((p.price, p.timestamp), (10_050 * DOLLAR, NOW));

    chainlink.set(&20_000, &NOW);
    assert_eq!(feed.lastprice(&btc()).unwrap().price, 10_100 * DOLLAR);
    chainlink.set(&1, &NOW);
    assert_eq!(feed.lastprice(&btc()).unwrap().price, 10_000 * DOLLAR);
}

#[test]
fn any_two_agreeing_oracles_are_enough() {
    let (_, feed, _, redstone, chainlink) = setup();
    redstone.set(&10_000, &NOW);
    assert_eq!(feed.lastprice(&btc()), None, "one oracle alone");
    chainlink.set(&10_100, &NOW);
    assert_eq!(feed.lastprice(&btc()).unwrap().price, 10_050 * DOLLAR);

    let (_, feed, reflector, _, chainlink) = setup();
    reflector.set(&(10_000 * DOLLAR), &NOW);
    chainlink.set(&10_200, &NOW);
    assert!(feed.lastprice(&btc()).is_some());
    chainlink.set(&10_201, &NOW);
    assert_eq!(feed.lastprice(&btc()), None);
}

#[test]
fn no_price_when_all_three_disagree() {
    let (_, feed, reflector, redstone, chainlink) = setup();
    reflector.set(&(10_000 * DOLLAR), &NOW);
    redstone.set(&11_000, &NOW);
    chainlink.set(&12_000, &NOW);
    assert_eq!(feed.lastprice(&btc()), None);
}

#[test]
fn stale_or_unlisted_prices_are_not_counted() {
    let (_, feed, reflector, redstone, chainlink) = setup();
    reflector.set(&(10_000 * DOLLAR), &(NOW - 901));
    redstone.set(&10_000, &(NOW - 93_601));
    chainlink.set(&10_000, &NOW);
    assert_eq!(feed.sources(&btc()).len(), 1);
    assert_eq!(feed.lastprice(&btc()), None);

    redstone.set(&10_000, &NOW);
    assert!(feed.lastprice(&btc()).is_some());
    assert_eq!(feed.lastprice(&Asset::Other(symbol_short!("SOL"))), None);
}
