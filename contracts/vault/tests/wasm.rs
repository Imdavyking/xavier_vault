//! Deploys the built wasm and runs a full four-market cycle.
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Ledger},
    token::StellarAssetClient,
    Address, BytesN, Env, Map, Symbol,
};
use xavier_common::{Asset, PRICE};
use xavier_perp::PerpMarketClient;
use xavier_price_feed::PriceFeedClient;
use xavier_spot_desk::SpotDeskClient;
use xavier_vault::{Config, Rules, VaultClient};

const U: i128 = 10_000_000;

fn report(env: &Env, step: &str) {
    let r = env.cost_estimate().resources();
    println!(
        "{step}: instructions={} mem={} disk_reads={} mem_reads={} writes={} write_bytes={} events_bytes={}",
        r.instructions,
        r.mem_bytes,
        r.disk_read_entries,
        r.memory_read_entries,
        r.write_entries,
        r.write_bytes,
        r.contract_events_size_bytes
    );
}

#[test]
fn wasm_fits_network_limits() {
    let env = Env::default();
    env.mock_all_auths();
    // The harness meters setup and every call together; each call is checked below.
    env.cost_estimate().disable_resource_limits();
    env.cost_estimate().budget().reset_unlimited();
    env.ledger().set_timestamp(1_800_000_000);
    let admin = Address::generate(&env);
    let user = Address::generate(&env);

    macro_rules! wasm {
        ($n:literal) => {
            &include_bytes!(concat!("../../../target/", $n, ".opt.wasm"))[..]
        };
    }

    let usd = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let feed_id = env.register(wasm!("price_feed"), (admin.clone(), Map::<Asset, Address>::new(&env)));
    let desk_id = env.register(wasm!("spot_desk"), (admin.clone(), usd.clone(), feed_id.clone(), 5u32, 600u64));
    let perp_id =
        env.register(wasm!("perp"), (admin.clone(), usd.clone(), feed_id.clone(), 5u32, 500u32, 10u32, 600u64));
    let feed = PriceFeedClient::new(&env, &feed_id);
    let desk = SpotDeskClient::new(&env, &desk_id);
    let perp = PerpMarketClient::new(&env, &perp_id);
    let money = StellarAssetClient::new(&env, &usd);
    money.mint(&desk_id, &(10_000_000 * U));
    money.mint(&admin, &(10_000_000 * U));
    money.mint(&user, &(10_000 * U));
    perp.fund(&admin, &(5_000_000 * U));

    let config = Config {
        admin: admin.clone(),
        strategist: admin.clone(),
        sentinel: admin.clone(),
        usd: usd.clone(),
        oracle: feed_id.clone(),
        desk: desk_id.clone(),
        perp: perp_id.clone(),
    };
    let rules = Rules {
        buffer_bps: 500,
        margin_bps: 3_333,
        min_margin_bps: 1_500,
        enter_rate_bps: 500,
        exit_rate_bps: 0,
        drift_bps: 100,
        slippage_bps: 50,
        price_band_bps: 100,
        proposal_ttl: 900,
        max_price_age: 600,
        min_deposit: U,
    };
    let vault = VaultClient::new(&env, &env.register(wasm!("vault"), (config, rules)));

    // Prices in cents, so that XLM can be below a dollar.
    let markets: [(Symbol, i128, u32); 4] = [
        (symbol_short!("BTC"), 9_000_000, 3_000),
        (symbol_short!("ETH"), 300_000, 2_500),
        (symbol_short!("XLM"), 25, 2_500),
        (symbol_short!("SOL"), 15_000, 2_000),
    ];
    for (s, price, weight) in markets.iter() {
        feed.set_price(&Asset::Other(s.clone()), &(price * PRICE / 100));
        let token = env.register_stellar_asset_contract_v2(admin.clone()).address();
        StellarAssetClient::new(&env, &token).mint(&desk_id, &(100_000 * U));
        desk.list(s, &token);
        perp.add_market(s, &300, &3_000, &5_000);
        // $400k of notional in each market, whatever the price.
        perp.open(&admin, s, &true, &(400_000 * U * 100 / price), &(100_000 * U));
        vault.add_market(s, weight);
    }

    vault.deposit(&user, &(10_000 * U), &0);
    report(&env, "deposit");
    let note = BytesN::from_array(&env, &[7; 32]);
    for (s, _, _) in markets.iter() {
        let id = vault.propose(s, &note);
        report(&env, "propose");
        vault.sign_off(&id, &note);
        vault.execute(&id, &note);
        report(&env, "execute");
    }
    vault.state();
    report(&env, "state");
    let got = vault.withdraw(&user, &vault.balance(&user), &0);
    report(&env, "withdraw");
    // Per-transaction ceilings, with headroom, for the heaviest call.
    let used = env.cost_estimate().resources();
    assert!(used.instructions < 80_000_000);
    assert!(used.mem_bytes < 32 * 1024 * 1024);
    assert!(used.write_entries <= 40);
    assert!(got > 9_900 * U);
}
