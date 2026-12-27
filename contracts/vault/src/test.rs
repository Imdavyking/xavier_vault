use crate::{Config, Rules, Status, Vault, VaultClient};
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, IntoVal, Map, Symbol, Val, Vec,
};
use xavier_common::{Asset, PRICE};
use xavier_perp::{PerpMarket, PerpMarketClient};
use xavier_price_feed::{PriceFeed, PriceFeedClient};
use xavier_spot_desk::{SpotDesk, SpotDeskClient};

const U: i128 = 10_000_000;
const BTC: Symbol = symbol_short!("BTC");

struct World {
    env: Env,
    vault: VaultClient<'static>,
    feed: PriceFeedClient<'static>,
    perp: PerpMarketClient<'static>,
    usd: Address,
    btc: Address,
    user: Address,
    sentinel: Address,
    strategist: Address,
}

impl World {
    fn new() -> Self {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(1_800_000_000);
        let admin = Address::generate(&env);
        let strategist = Address::generate(&env);
        let sentinel = Address::generate(&env);
        let user = Address::generate(&env);
        let longs = Address::generate(&env);

        let usd = env.register_stellar_asset_contract_v2(admin.clone()).address();
        let btc = env.register_stellar_asset_contract_v2(admin.clone()).address();

        let feed_id = env.register(PriceFeed, (admin.clone(), Map::<Asset, Address>::new(&env)));
        let feed = PriceFeedClient::new(&env, &feed_id);
        feed.set_price(&Asset::Other(BTC), &(4_000 * PRICE));

        let desk_id = env.register(SpotDesk, (admin.clone(), usd.clone(), feed_id.clone(), 5u32, 600u64));
        SpotDeskClient::new(&env, &desk_id).list(&BTC, &btc);

        let perp_id =
            env.register(PerpMarket, (admin.clone(), usd.clone(), feed_id.clone(), 5u32, 500u32, 10u32, 600u64));
        let perp = PerpMarketClient::new(&env, &perp_id);
        perp.add_market(&BTC, &300, &3_000, &5_000);

        let usd_admin = StellarAssetClient::new(&env, &usd);
        usd_admin.mint(&user, &(10_000 * U));
        usd_admin.mint(&desk_id, &(10_000_000 * U));
        usd_admin.mint(&admin, &(10_000_000 * U));
        usd_admin.mint(&longs, &(1_000_000 * U));
        StellarAssetClient::new(&env, &btc).mint(&desk_id, &(10_000 * U));
        perp.fund(&admin, &(5_000_000 * U));
        perp.open(&longs, &BTC, &true, &(100 * U), &(100_000 * U));

        let config = Config {
            admin: admin.clone(),
            strategist: strategist.clone(),
            sentinel: sentinel.clone(),
            usd: usd.clone(),
            oracle: feed_id,
            desk: desk_id,
            perp: perp_id,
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
        let vault_id = env.register(Vault, (config, rules));
        let vault = VaultClient::new(&env, &vault_id);
        vault.add_market(&BTC, &10_000);
        World { env, vault, feed, perp, usd, btc, user, sentinel, strategist }
    }

    fn note(&self, n: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[n; 32])
    }
    fn tick(&self, secs: u64, price: i128) {
        let t = self.env.ledger().timestamp();
        self.env.ledger().set_timestamp(t + secs);
        self.feed.set_price(&Asset::Other(BTC), &(price * PRICE));
    }
    fn hedge(&self) -> u64 {
        let id = self.vault.propose(&BTC, &self.note(1));
        self.vault.sign_off(&id, &self.note(2));
        self.vault.execute(&id, &self.note(3));
        id
    }
    fn usd_of(&self, a: &Address) -> i128 {
        TokenClient::new(&self.env, &self.usd).balance(a)
    }
}

#[test]
fn hedge_legs_are_equal_in_size() {
    let w = World::new();
    w.vault.deposit(&w.user, &(10_000 * U), &0);
    let id = w.hedge();
    let m = w.vault.state().markets.get(0).unwrap();
    assert!(m.units > 0);
    assert_eq!(m.units, m.perp_size);
    assert_eq!(TokenClient::new(&w.env, &w.btc).balance(&w.vault.address), m.units);
    assert_eq!(w.vault.get_proposal(&id).status, Status::Executed);
    assert_eq!(w.vault.record_count(), 3);
}

#[test]
fn price_moves_cancel_out() {
    let w = World::new();
    w.vault.deposit(&w.user, &(10_000 * U), &0);
    w.hedge();
    let before = w.vault.state().nav;
    w.tick(0, 4_400);
    let up = w.vault.state().nav;
    w.tick(0, 3_600);
    let down = w.vault.state().nav;
    assert!((up - before).abs() < U / 100, "up {up} before {before}");
    assert!((down - before).abs() < U / 100);
}

#[test]
fn shorts_collect_funding() {
    let w = World::new();
    w.vault.deposit(&w.user, &(10_000 * U), &0);
    w.hedge();
    let before = w.vault.state().nav;
    w.tick(30 * 86_400, 4_000);
    let after = w.vault.state().nav;
    assert!(after > before);
    let got = w.vault.withdraw(&w.user, &w.vault.balance(&w.user), &0);
    assert!(got > 10_000 * U, "funding should beat costs over 30 days: {got}");
    assert_eq!(w.vault.total_supply(), 0);
    assert_eq!(w.vault.state().markets.get(0).unwrap().units, 0);
    assert_eq!(w.usd_of(&w.user), got);
}

#[test]
fn partial_withdraw_is_pro_rata() {
    let w = World::new();
    w.vault.deposit(&w.user, &(10_000 * U), &0);
    w.hedge();
    let held = w.vault.state().markets.get(0).unwrap().units;
    let half = w.vault.balance(&w.user) / 2;
    let got = w.vault.withdraw(&w.user, &half, &0);
    let m = w.vault.state().markets.get(0).unwrap();
    assert!((m.units - held / 2).abs() <= 1);
    assert_eq!(m.units, m.perp_size);
    assert!(got > 4_900 * U && got < 5_000 * U);
}

#[test]
#[should_panic(expected = "Error(Contract, #105)")]
fn adding_risk_needs_the_sentinel() {
    let w = World::new();
    w.vault.deposit(&w.user, &(10_000 * U), &0);
    let id = w.vault.propose(&BTC, &w.note(1));
    w.vault.execute(&id, &w.note(2));
}

#[test]
#[should_panic(expected = "Error(Contract, #108)")]
fn vetoed_trades_never_run() {
    let w = World::new();
    w.vault.deposit(&w.user, &(10_000 * U), &0);
    let id = w.vault.propose(&BTC, &w.note(1));
    w.vault.veto(&id, &w.note(2));
    w.vault.execute(&id, &w.note(3));
}

#[test]
#[should_panic(expected = "Error(Contract, #107)")]
fn stale_approval_is_rejected_after_a_price_jump() {
    let w = World::new();
    w.vault.deposit(&w.user, &(10_000 * U), &0);
    let id = w.vault.propose(&BTC, &w.note(1));
    w.vault.sign_off(&id, &w.note(2));
    w.tick(10, 4_200);
    w.vault.execute(&id, &w.note(3));
}

#[test]
fn unwinds_without_approval_when_funding_turns() {
    let w = World::new();
    w.vault.deposit(&w.user, &(10_000 * U), &0);
    w.hedge();
    // A heavy short crowd flips funding negative.
    let bear = Address::generate(&w.env);
    StellarAssetClient::new(&w.env, &w.usd).mint(&bear, &(2_000_000 * U));
    w.perp.open(&bear, &BTC, &false, &(400 * U), &(500_000 * U));
    let id = w.vault.propose(&BTC, &w.note(4));
    assert!(!w.vault.get_proposal(&id).adds_risk);
    w.vault.execute(&id, &w.note(5));
    assert_eq!(w.vault.state().markets.get(0).unwrap().units, 0);
}

#[test]
fn protect_tops_up_or_delevers() {
    let w = World::new();
    w.vault.deposit(&w.user, &(10_000 * U), &0);
    w.hedge();
    w.tick(0, 5_000);
    w.vault.protect(&BTC);
    let m = w.vault.state().markets.get(0).unwrap();
    assert_eq!(m.units, m.perp_size);
}

#[test]
fn pause_blocks_deposits_but_not_withdrawals() {
    let w = World::new();
    w.vault.deposit(&w.user, &(1_000 * U), &0);
    w.vault.pause(&w.sentinel);
    assert!(w.vault.try_deposit(&w.user, &(1_000 * U), &0).is_err());
    w.vault.withdraw(&w.user, &w.vault.balance(&w.user), &0);
    assert_eq!(w.usd_of(&w.user), 10_000 * U);
}

/// No blanket mocking: only the signatures a real user and the two agents
/// would give. The vault's own nested transfers must authorise themselves.
#[test]
fn full_cycle_with_strict_authorisation() {
    let w = World::new();
    let env = &w.env;
    let amount = 10_000 * U;
    let vault = &w.vault.address;
    let call = |who: &Address, fn_name: &'static str, args: Vec<Val>, sub: &[MockAuthInvoke]| {
        env.mock_auths(&[MockAuth {
            address: who,
            invoke: &MockAuthInvoke { contract: vault, fn_name, args, sub_invokes: sub },
        }]);
    };

    call(
        &w.user,
        "deposit",
        (w.user.clone(), amount, 0i128).into_val(env),
        &[MockAuthInvoke {
            contract: &w.usd,
            fn_name: "transfer",
            args: (w.user.clone(), vault.clone(), amount).into_val(env),
            sub_invokes: &[],
        }],
    );
    let shares = w.vault.deposit(&w.user, &amount, &0);

    call(&w.strategist, "propose", (BTC, w.note(1)).into_val(env), &[]);
    let id = w.vault.propose(&BTC, &w.note(1));
    call(&w.sentinel, "sign_off", (id, w.note(2)).into_val(env), &[]);
    w.vault.sign_off(&id, &w.note(2));
    call(&w.strategist, "execute", (id, w.note(3)).into_val(env), &[]);
    w.vault.execute(&id, &w.note(3));
    assert!(w.vault.state().markets.get(0).unwrap().units > 0);

    env.mock_all_auths();
    w.tick(0, 5_000);
    env.set_auths(&[]);
    w.vault.protect(&BTC);

    call(&w.user, "withdraw", (w.user.clone(), shares, 0i128).into_val(env), &[]);
    w.vault.withdraw(&w.user, &shares, &0);
    assert_eq!(w.vault.total_supply(), 0);
}

#[test]
fn strangers_cannot_drive_the_vault() {
    let w = World::new();
    w.vault.deposit(&w.user, &(1_000 * U), &0);
    w.env.set_auths(&[]);
    assert!(w.vault.try_propose(&BTC, &w.note(1)).is_err());
    assert!(w.vault.try_withdraw(&w.user, &U, &0).is_err());
    assert!(w.vault.try_pause(&Address::generate(&w.env)).is_err());
}

#[test]
fn four_markets_is_the_limit() {
    let w = World::new();
    w.vault.add_market(&BTC, &3_000);
    w.vault.add_market(&symbol_short!("ETH"), &2_500);
    w.vault.add_market(&symbol_short!("XLM"), &2_500);
    w.vault.add_market(&symbol_short!("SOL"), &2_000);
    assert!(w.vault.try_add_market(&symbol_short!("DOGE"), &0).is_err());
    assert!(w.vault.try_add_market(&symbol_short!("SOL"), &2_001).is_err());
}

#[test]
fn testnet_reserve_stays_out_of_the_share_price() {
    let w = World::new();
    let admin = Address::generate(&w.env);
    let other = w.env.register_stellar_asset_contract_v2(admin).address();
    let funder = Address::generate(&w.env);
    StellarAssetClient::new(&w.env, &other).mint(&funder, &(500 * U));
    assert!(w.vault.try_fund_reserve(&funder, &U).is_err());
    w.vault.set_testnet_mode(&true, &other);
    let nav = w.vault.state().nav;
    w.vault.fund_reserve(&funder, &(500 * U));
    assert_eq!(w.vault.testnet_reserve(), 500 * U);
    assert_eq!(w.vault.state().nav, nav);
    w.vault.withdraw_reserve(&(500 * U));
    assert_eq!(w.vault.testnet_reserve(), 0);
}
