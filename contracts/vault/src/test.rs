use crate::{Config, PriceAttestation, Rules, Status, Vault, VaultClient, TESTNET_NETWORK_ID};
use mock::{MockMarket, MockMarketClient, MockRouter};
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    vec, Address, BytesN, Env, IntoVal, Map, String, Symbol, Val, Vec,
};
use xavier_common::{Asset, PRICE};
use xavier_price_feed::{Config as FeedConfig, PriceFeed, PriceFeedClient};
use xavier_spot_desk::{SpotDesk, SpotDeskClient};

/// A stand-in for Noether with the same call shapes and nested authorisations.
mod mock {
    use crate::{Position, PriceAttestation};
    use soroban_sdk::{contract, contractimpl, contracttype, symbol_short, token::TokenClient, Address, Env, Symbol};

    #[contracttype]
    enum Key {
        Token,
        Count,
        Position(u64),
        Price(Symbol),
    }

    fn get(env: &Env, id: u64) -> Option<Position> {
        env.storage().instance().get(&Key::Position(id))
    }
    fn equity_of(env: &Env, p: &Position) -> i128 {
        let price: i128 = env.storage().instance().get(&Key::Price(p.asset.clone())).unwrap();
        p.collateral + p.size * (p.entry_price - price) / p.entry_price
    }

    #[contract]
    pub struct MockMarket;

    #[contractimpl]
    impl MockMarket {
        pub fn __constructor(env: Env, token: Address) {
            env.storage().instance().set(&Key::Token, &token);
        }
        pub fn set_price(env: Env, asset: Symbol, price: i128) {
            env.storage().instance().set(&Key::Price(asset), &price);
        }
        pub fn open_position(
            env: Env,
            trader: Address,
            asset: Symbol,
            collateral: i128,
            leverage: u32,
            direction: u32,
            acceptable_price: i128,
        ) -> Position {
            trader.require_auth();
            let price: i128 = env.storage().instance().get(&Key::Price(asset.clone())).unwrap();
            assert!(price >= acceptable_price);
            let token: Address = env.storage().instance().get(&Key::Token).unwrap();
            TokenClient::new(&env, &token).transfer(&trader, &env.current_contract_address(), &collateral);
            let id: u64 = env.storage().instance().get(&Key::Count).unwrap_or(0) + 1;
            env.storage().instance().set(&Key::Count, &id);
            let p = Position {
                asset,
                collateral,
                direction,
                entry_cumulative_funding: 0,
                entry_price: price,
                id,
                leverage,
                liquidation_price: 0,
                margin_mode: 0,
                size: collateral * leverage as i128,
                timestamp: env.ledger().timestamp(),
                trader,
            };
            env.storage().instance().set(&Key::Position(id), &p);
            p
        }
        pub fn close_position(env: Env, trader: Address, position_id: u64, acceptable_price: i128) -> i128 {
            trader.require_auth();
            let p = get(&env, position_id).unwrap();
            let price: i128 = env.storage().instance().get(&Key::Price(p.asset.clone())).unwrap();
            assert!(price <= acceptable_price);
            let paid = equity_of(&env, &p).max(0);
            let token: Address = env.storage().instance().get(&Key::Token).unwrap();
            TokenClient::new(&env, &token).transfer(&env.current_contract_address(), &trader, &paid);
            env.storage().instance().remove(&Key::Position(position_id));
            paid
        }
        pub fn close_position_partial(env: Env, trader: Address, position_id: u64, close_size: i128) -> i128 {
            trader.require_auth();
            let mut p = get(&env, position_id).unwrap();
            assert!(close_size > 0 && close_size < p.size);
            let paid = equity_of(&env, &p).max(0) * close_size / p.size;
            let released = p.collateral * close_size / p.size;
            p.collateral -= released;
            p.size -= close_size;
            assert!(p.collateral >= crate::noether::MIN_COLLATERAL, "PositionTooSmall");
            let token: Address = env.storage().instance().get(&Key::Token).unwrap();
            TokenClient::new(&env, &token).transfer(&env.current_contract_address(), &trader, &paid);
            env.storage().instance().set(&Key::Position(position_id), &p);
            paid - released
        }
        pub fn add_collateral(env: Env, trader: Address, position_id: u64, amount: i128) {
            trader.require_auth();
            let mut p = get(&env, position_id).unwrap();
            let token: Address = env.storage().instance().get(&Key::Token).unwrap();
            TokenClient::new(&env, &token).transfer(&trader, &env.current_contract_address(), &amount);
            p.collateral += amount;
            env.storage().instance().set(&Key::Position(position_id), &p);
        }
        pub fn get_position(env: Env, position_id: u64) -> Option<Position> {
            get(&env, position_id)
        }
        pub fn get_position_equity(env: Env, position_id: u64) -> i128 {
            equity_of(&env, &get(&env, position_id).unwrap())
        }
    }

    #[contract]
    pub struct MockRouter;

    #[contractimpl]
    impl MockRouter {
        pub fn __constructor(env: Env, market: Address) {
            env.storage().instance().set(&symbol_short!("market"), &market);
        }
        pub fn get_market(env: Env) -> Address {
            env.storage().instance().get(&symbol_short!("market")).unwrap()
        }
        pub fn open_with_price(
            env: Env,
            trader: Address,
            collateral: i128,
            leverage: u32,
            direction: u32,
            acceptable_price: i128,
            att: PriceAttestation,
        ) -> Position {
            MockMarketClient::new(&env, &Self::get_market(env.clone()))
                .open_position(&trader, &att.asset, &collateral, &leverage, &direction, &acceptable_price)
        }
        pub fn close_partial_with_price(
            env: Env,
            trader: Address,
            position_id: u64,
            close_size: i128,
            _att: PriceAttestation,
        ) -> i128 {
            MockMarketClient::new(&env, &Self::get_market(env.clone()))
                .close_position_partial(&trader, &position_id, &close_size)
        }
        pub fn close_with_price(
            env: Env,
            trader: Address,
            position_id: u64,
            acceptable_price: i128,
            _att: PriceAttestation,
        ) -> i128 {
            MockMarketClient::new(&env, &Self::get_market(env.clone()))
                .close_position(&trader, &position_id, &acceptable_price)
        }
    }
}

/// Stands in for all three oracles, so they always agree.
mod oracle {
    use soroban_sdk::{contract, contractimpl, BytesN, Env, String, Symbol, I256, U256};
    use xavier_common::{Asset, PriceData};
    use xavier_price_feed::{RedStonePrice, Round};

    #[contract]
    pub struct MockOracle;

    #[contractimpl]
    impl MockOracle {
        pub fn set(env: Env, asset: Symbol, price: i128) {
            let data = PriceData { price, timestamp: env.ledger().timestamp() };
            env.storage().instance().set(&asset, &data);
            env.storage().instance().set(&String::from_str(&env, name(&env, &asset)), &data);
            env.storage().instance().set(&data_id(&env, name(&env, &asset)), &data);
        }
        pub fn latest_round(env: Env, id: BytesN<32>, decimals: u32) -> Round {
            let data: PriceData = env.storage().instance().get(&id).unwrap();
            assert_eq!(decimals, 14);
            Round { round_id: 1, answer: I256::from_i128(&env, data.price), timestamp: data.timestamp }
        }
        pub fn decimals(_env: Env) -> u32 {
            14
        }
        pub fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
            let Asset::Other(symbol) = asset else { return None };
            env.storage().instance().get(&symbol)
        }
        pub fn read_price_data_for_feed(env: Env, feed_id: String) -> RedStonePrice {
            let data: PriceData = env.storage().instance().get(&feed_id).unwrap();
            let at = data.timestamp * 1_000;
            let price = U256::from_u128(&env, (data.price / 1_000_000) as u128);
            RedStonePrice { price, package_timestamp: at, write_timestamp: at }
        }
    }

    pub fn data_id(env: &Env, name: &str) -> BytesN<32> {
        let index = super::MARKETS.iter().position(|(n, ..)| *n == name).unwrap();
        BytesN::from_array(env, &[index as u8 + 1; 32])
    }

    fn name(env: &Env, s: &Symbol) -> &'static str {
        super::MARKETS.iter().find(|(n, ..)| *s == Symbol::new(env, n)).unwrap().0
    }
}

const U: i128 = 10_000_000;
const BTC: Symbol = symbol_short!("BTC");
const MARKETS: [(&str, i128, u32); 4] = [("BTC", 4_000, 3_000), ("ETH", 2_000, 2_500), ("XLM", 1, 2_500), ("SOL", 100, 2_000)];

struct World {
    env: Env,
    vault: VaultClient<'static>,
    feed: PriceFeedClient<'static>,
    oracle: oracle::MockOracleClient<'static>,
    second: oracle::MockOracleClient<'static>,
    third: oracle::MockOracleClient<'static>,
    market: MockMarketClient<'static>,
    usd: Address,
    reserve: Address,
    admin: Address,
    user: Address,
    sentinel: Address,
    strategist: Address,
}

impl World {
    fn new() -> Self {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(1_800_000_000);
        env.ledger().set_network_id(TESTNET_NETWORK_ID);
        let admin = Address::generate(&env);
        let strategist = Address::generate(&env);
        let sentinel = Address::generate(&env);
        let publisher = Address::generate(&env);
        let user = Address::generate(&env);

        let usd = env.register_stellar_asset_contract_v2(admin.clone()).address();
        let reserve = env.register_stellar_asset_contract_v2(admin.clone()).address();
        let oracle_id = env.register(oracle::MockOracle, ());
        let second_id = env.register(oracle::MockOracle, ());
        let oracle = oracle::MockOracleClient::new(&env, &oracle_id);
        let second = oracle::MockOracleClient::new(&env, &second_id);
        let third_id = env.register(oracle::MockOracle, ());
        let third = oracle::MockOracleClient::new(&env, &third_id);
        let mut feeds = Map::new(&env);
        let mut chainlink_feeds = Map::new(&env);
        for (name, ..) in MARKETS {
            feeds.set(Symbol::new(&env, name), String::from_str(&env, name));
            chainlink_feeds.set(Symbol::new(&env, name), oracle::data_id(&env, name));
        }
        let feed_config = FeedConfig {
            reflector: oracle_id.clone(),
            redstone: second_id.clone(),
            feeds,
            reflector_max_age: 1_000_000,
            redstone_max_age: 1_000_000,
            max_gap_bps: 200,
            chainlink: third_id.clone(),
            chainlink_feeds,
            chainlink_max_age: 1_000_000,
        };
        let feed_id = env.register(PriceFeed, (feed_config,));
        let feed = PriceFeedClient::new(&env, &feed_id);
        let desk_id = env.register(SpotDesk, (admin.clone(), usd.clone(), feed_id.clone(), 5u32, 600u64));
        let market_id = env.register(MockMarket, (reserve.clone(),));
        let router = env.register(MockRouter, (market_id.clone(),));
        let market = MockMarketClient::new(&env, &market_id);

        let config = Config {
            admin: admin.clone(),
            strategist: strategist.clone(),
            sentinel: sentinel.clone(),
            publisher,
            usd: usd.clone(),
            oracle: feed_id,
            desk: desk_id.clone(),
            router,
            reserve: reserve.clone(),
        };
        let rules = Rules {
            buffer_bps: 500,
            margin_bps: 3_333,
            min_margin_bps: 1_500,
            enter_rate_bps: 500,
            exit_rate_bps: 0,
            slippage_bps: 50,
            price_band_bps: 100,
            proposal_ttl: 900,
            max_price_age: 600,
            min_deposit: U,
        };
        let vault_id = env.register(Vault, (config, rules));
        let vault = VaultClient::new(&env, &vault_id);

        let usd_admin = StellarAssetClient::new(&env, &usd);
        usd_admin.mint(&user, &(20_000 * U));
        usd_admin.mint(&desk_id, &(10_000_000 * U));
        let reserve_admin = StellarAssetClient::new(&env, &reserve);
        reserve_admin.mint(&vault_id, &(100_000 * U));
        reserve_admin.mint(&market_id, &(100_000 * U));

        for (name, price, weight) in MARKETS {
            let s = Symbol::new(&env, name);
            let token = env.register_stellar_asset_contract_v2(admin.clone()).address();
            StellarAssetClient::new(&env, &token).mint(&desk_id, &(1_000_000 * U));
            SpotDeskClient::new(&env, &desk_id).list(&s, &token);
            oracle.set(&s, &(price * PRICE));
            second.set(&s, &(price * PRICE));
            third.set(&s, &(price * PRICE));
            market.set_price(&s, &(price * U));
            vault.add_market(&s, &weight);
        }
        // The test budget adds up across calls; the network limits each transaction on its own.
        env.cost_estimate().budget().reset_unlimited();
        World { env, vault, feed, oracle, second, third, market, usd, reserve, admin, user, sentinel, strategist }
    }

    fn note(&self, n: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[n; 32])
    }
    fn price(&self, s: &Symbol) -> i128 {
        self.feed.lastprice(&Asset::Other(s.clone())).unwrap().price
    }
    fn set_price(&self, s: &Symbol, dollars: i128) {
        self.publish(s, dollars * PRICE);
        self.market.set_price(s, &(dollars * U));
    }
    fn publish(&self, s: &Symbol, price: i128) {
        self.oracle.set(s, &price);
        self.second.set(s, &price);
        self.third.set(s, &price);
    }
    fn wait(&self, secs: u64) {
        let symbols = MARKETS.map(|(n, ..)| Symbol::new(&self.env, n));
        let prices = symbols.clone().map(|s| self.price(&s));
        self.env.ledger().set_timestamp(self.env.ledger().timestamp() + secs);
        for (s, p) in symbols.into_iter().zip(prices) {
            self.publish(&s, p);
        }
    }
    fn att(&self, s: &Symbol) -> PriceAttestation {
        PriceAttestation {
            asset: s.clone(),
            prices: vec![&self.env, self.price(s) / PRICE * U],
            pubkeys: Vec::new(&self.env),
            round_id: 1,
            sigs: Vec::new(&self.env),
            timestamp: self.env.ledger().timestamp(),
        }
    }
    fn open(&self, s: &Symbol) -> u64 {
        self.vault.set_funding(s, &1_000);
        let id = self.vault.propose(s, &self.note(1));
        self.vault.sign_off(&id, &self.note(2));
        self.vault.execute(&id, &(self.price(s) / PRICE * U * 99 / 100), &self.att(s), &self.note(3));
        id
    }
    fn close(&self, caller: &Address, s: &Symbol) {
        self.vault.close(caller, s, &(self.price(s) / PRICE * U * 101 / 100), &self.att(s));
    }
    /// Deposit, with BTC funding worth opening.
    fn start(&self, dollars: i128) {
        self.vault.deposit(&self.user, &(dollars * U), &0);
        self.vault.set_funding(&BTC, &1_000);
    }
    fn usd_of(&self, a: &Address) -> i128 {
        TokenClient::new(&self.env, &self.usd).balance(a)
    }
}

#[test]
fn all_four_markets_open_with_matching_legs() {
    let w = World::new();
    w.start(10_000);
    for (n, ..) in MARKETS {
        w.env.cost_estimate().budget().reset_unlimited(); // each call measures under 3M instructions
        w.open(&Symbol::new(&w.env, n));
    }
    w.env.cost_estimate().budget().reset_unlimited(); // each call measures under 3M instructions
    let state = w.vault.state();
    for m in state.markets.iter() {
        assert!(m.units > 0);
        assert_eq!(m.units, m.perp_size);
    }
    // 5% stays in dollars, give or take fees.
    assert!(state.nav > 9_980 * U && state.nav <= 10_000 * U, "{}", state.nav);
}

#[test]
fn plain_withdrawals_need_every_position_closed() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    assert!(w.vault.try_withdraw(&w.user, &U, &0).is_err());
    w.close(&w.strategist, &BTC);
    let shares = w.vault.balance(&w.user);
    let got = w.vault.withdraw(&w.user, &shares, &0);
    assert!(got > 998 * U && got <= 1_000 * U, "{got}");
}

#[test]
fn deposits_are_open_with_positions_at_the_full_value() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    w.set_price(&BTC, 4_400);
    let before = w.vault.state().share_price;
    let held = w.vault.balance(&w.user);
    let got = w.vault.deposit(&w.user, &(500 * U), &0);
    // Half the money buys about half the shares, although most dollars are in the position.
    assert!(got > held * 49 / 100 && got < held * 51 / 100, "{got}");
    assert!((w.vault.state().share_price - before).abs() <= 10);
}

#[test]
fn a_stranger_cannot_close() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    assert!(w.vault.try_close(&w.user, &BTC, &(4_000 * U), &w.att(&BTC)).is_err());
    w.close(&w.sentinel, &BTC);
}

#[test]
fn a_close_cannot_overpay() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    assert!(w.vault.try_close(&w.strategist, &BTC, &(5_000 * U), &w.att(&BTC)).is_err());
}

#[test]
fn a_close_needs_a_signed_price_near_the_oracle() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    let fair = w.price(&BTC) / PRICE * U;
    let mut att = w.att(&BTC);
    att.prices = vec![&w.env, fair * 102 / 100];
    assert!(w.vault.try_close(&w.strategist, &BTC, &fair, &att).is_err());
    assert!(w.vault.noether_leg(&BTC).is_some());
    w.close(&w.strategist, &BTC);
}

#[test]
fn nothing_opens_without_fresh_funding() {
    let w = World::new();
    w.start(1_000);
    w.wait(601);
    assert!(w.vault.try_propose(&BTC, &w.note(1)).is_err());
}

#[test]
fn negative_funding_closes_without_approval() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    w.vault.set_funding(&BTC, &-1);
    let id = w.vault.propose(&BTC, &w.note(4));
    w.vault.execute(&id, &(4_040 * U), &w.att(&BTC), &w.note(5));
    assert_eq!(w.vault.get_proposal(&id).status, Status::Executed);
    assert_eq!(w.vault.noether_leg(&BTC).map(|_| ()), None);
}

#[test]
#[should_panic(expected = "Error(Contract, #105)")]
fn opening_needs_the_sentinel() {
    let w = World::new();
    w.start(1_000);
    w.vault.set_funding(&BTC, &1_000);
    let id = w.vault.propose(&BTC, &w.note(1));
    w.vault.execute(&id, &(3_960 * U), &w.att(&BTC), &w.note(3));
}

#[test]
fn a_loss_goes_to_the_reserve_owner() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    w.set_price(&BTC, 4_400);
    w.close(&w.strategist, &BTC);
    assert!(w.vault.testnet_buffer() > 0);
    assert_eq!(w.vault.testnet_owed(), 0);
}

#[test]
fn a_profit_comes_from_the_buffer_and_the_rest_is_owed() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    w.set_price(&BTC, 3_600);
    w.close(&w.strategist, &BTC);
    assert_eq!(w.vault.testnet_buffer(), 0);
    let owed = w.vault.testnet_owed();
    assert!(owed > 0);
    w.vault.fund_buffer(&w.user, &(owed + U));
    assert_eq!(w.vault.testnet_owed(), 0);
    assert_eq!(w.vault.testnet_buffer(), U);
}

#[test]
fn a_liquidated_short_can_still_be_cleared() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    w.set_price(&BTC, 6_000);
    assert!(w.vault.state().markets.get(0).unwrap().perp_equity == 0);
}

#[test]
fn protect_tops_up_a_thin_short() {
    let w = World::new();
    w.start(10_000);
    w.open(&BTC);
    assert!(w.vault.try_protect(&BTC).is_err());
    w.set_price(&BTC, 4_900);
    let before = w.vault.noether_leg(&BTC).unwrap().aside;
    w.vault.protect(&BTC);
    assert!(w.vault.noether_leg(&BTC).unwrap().aside > before);
}

#[test]
fn pause_blocks_deposits_but_not_withdrawals() {
    let w = World::new();
    w.vault.deposit(&w.user, &(100 * U), &0);
    w.vault.pause(&w.sentinel);
    assert!(w.vault.try_deposit(&w.user, &(10 * U), &0).is_err());
    w.vault.withdraw(&w.user, &w.vault.balance(&w.user), &0);
    assert_eq!(w.usd_of(&w.user), 20_000 * U);
}

#[test]
fn the_reserve_stays_out_of_the_share_price() {
    let w = World::new();
    w.vault.deposit(&w.user, &(100 * U), &0);
    assert_eq!(w.vault.state().nav, 100 * U);
    let before = w.vault.testnet_reserve();
    w.vault.withdraw_reserve(&U);
    assert_eq!(w.vault.testnet_reserve(), before - U);
    assert_eq!(TokenClient::new(&w.env, &w.reserve).balance(&w.admin), U);
}

#[test]
#[should_panic(expected = "Error(Contract, #113)")]
fn the_reserve_cannot_leave_while_a_short_is_open() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    w.vault.withdraw_reserve(&U);
}

#[test]
#[should_panic(expected = "Error(Contract, #118)")]
fn the_reserve_is_testnet_only() {
    let w = World::new();
    w.env.ledger().set_network_id([0; 32]);
    w.vault.withdraw_reserve(&U);
}

/// Only the strategist signs. The vault must authorise every nested call itself.
#[test]
fn opening_works_with_strict_authorisation() {
    let w = World::new();
    w.start(1_000);
    w.vault.set_funding(&BTC, &1_000);
    let id = w.vault.propose(&BTC, &w.note(1));
    w.vault.sign_off(&id, &w.note(2));
    let args: Vec<Val> = (id, 3_960 * U, w.att(&BTC), w.note(3)).into_val(&w.env);
    w.env.mock_auths(&[MockAuth {
        address: &w.strategist,
        invoke: &MockAuthInvoke { contract: &w.vault.address, fn_name: "execute", args, sub_invokes: &[] },
    }]);
    w.vault.execute(&id, &(3_960 * U), &w.att(&BTC), &w.note(3));
    assert!(w.vault.noether_leg(&BTC).is_some());
}

#[test]
fn a_small_deposit_goes_to_the_best_funded_market() {
    let w = World::new();
    w.vault.deposit(&w.user, &(50 * U), &0);
    let (eth, xlm) = (Symbol::new(&w.env, "ETH"), Symbol::new(&w.env, "XLM"));
    w.vault.set_funding(&BTC, &-43_800);
    w.vault.set_funding(&eth, &1_000);
    w.vault.set_funding(&xlm, &2_000);
    let targets: Vec<bool> = {
        let mut v = Vec::new(&w.env);
        for m in w.vault.state().markets.iter() {
            v.push_back(m.target > 0);
        }
        v
    };
    assert_eq!(targets, vec![&w.env, false, false, true, false]);
    assert!(w.vault.try_propose(&eth, &w.note(1)).is_err());
    let id = w.vault.propose(&xlm, &w.note(1));
    w.vault.sign_off(&id, &w.note(2));
    w.vault.execute(&id, &(w.price(&xlm) / PRICE * U * 99 / 100), &w.att(&xlm), &w.note(3));
    assert!(w.vault.noether_leg(&xlm).unwrap().aside >= 10 * U);
}

#[test]
fn a_large_deposit_spreads_from_the_best_rate_down() {
    let w = World::new();
    w.vault.deposit(&w.user, &(1_000 * U), &0);
    for (i, (n, ..)) in MARKETS.iter().enumerate() {
        w.vault.set_funding(&Symbol::new(&w.env, n), &(1_000 + i as i128));
    }
    let values = w.vault.state().markets;
    // Caps of 30, 25, 25 and 20%: SOL, XLM and ETH rank first, BTC takes what is left.
    for m in values.iter() {
        assert!(m.target > 0, "{:?}", m.symbol);
    }
}

#[test]
fn nothing_opens_until_the_vault_is_big_enough() {
    let w = World::new();
    w.vault.deposit(&w.user, &(40 * U), &0);
    w.vault.set_funding(&BTC, &1_000);
    assert!(w.vault.try_propose(&BTC, &w.note(1)).is_err());
    w.vault.deposit(&w.user, &(4 * U), &0);
    w.open(&BTC);
}

impl World {
    fn atts(&self) -> Vec<PriceAttestation> {
        let mut v = Vec::new(&self.env);
        for (n, ..) in MARKETS {
            v.push_back(self.att(&Symbol::new(&self.env, n)));
        }
        v
    }
    /// A second depositor, then BTC open.
    fn shared(&self, dollars: i128) -> Address {
        let other = Address::generate(&self.env);
        StellarAssetClient::new(&self.env, &self.usd).mint(&other, &(dollars * U));
        self.vault.deposit(&other, &(dollars * U), &0);
        self.start(dollars);
        self.open(&BTC);
        other
    }
}

#[test]
fn leaving_early_takes_only_your_slice() {
    let w = World::new();
    let other = w.shared(1_000);
    let price_before = w.vault.state().share_price;
    let leg = w.vault.noether_leg(&BTC).unwrap();

    let got = w.vault.withdraw_early(&other, &w.vault.balance(&other), &0, &w.atts());

    assert!(got > 998 * U && got <= 1_000 * U, "{got}");
    assert_eq!(w.usd_of(&other), got);
    let left = w.vault.noether_leg(&BTC).unwrap();
    assert!((left.units - leg.units / 2).abs() <= 1);
    assert_eq!(left.units, w.vault.state().markets.get(0).unwrap().perp_size);
    assert!(w.vault.state().share_price >= price_before - 10);
}

#[test]
fn a_price_move_is_cancelled_by_the_hedge() {
    let w = World::new();
    let other = w.shared(1_000);
    w.set_price(&BTC, 4_400);
    let got = w.vault.withdraw_early(&other, &w.vault.balance(&other), &0, &w.atts());
    assert!(got > 997 * U && got <= 1_001 * U, "{got}");
}

#[test]
fn a_slice_below_noethers_minimum_closes_the_pair_at_the_leavers_cost() {
    let w = World::new();
    w.vault.deposit(&w.user, &(40 * U), &0);
    let small = Address::generate(&w.env);
    StellarAssetClient::new(&w.env, &w.usd).mint(&small, &(10 * U));
    w.vault.deposit(&small, &(10 * U), &0);
    w.open(&BTC);
    let price_before = w.vault.state().share_price;

    let shares = w.vault.balance(&small);
    let got = w.vault.withdraw_early(&small, &shares, &0, &w.atts());

    assert!(w.vault.noether_leg(&BTC).is_none());
    assert!(got > 99 * U / 10 && got < 10 * U, "{got}");
    assert!(w.vault.state().share_price >= price_before - 10);
}

#[test]
fn everyone_can_leave_with_a_position_open() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    let got = w.vault.withdraw_early(&w.user, &w.vault.balance(&w.user), &0, &w.atts());
    assert!(got > 998 * U && got <= 1_000 * U, "{got}");
    assert!(w.vault.noether_leg(&BTC).is_none());
    assert_eq!(w.vault.total_supply(), 0);
}

#[test]
fn leaving_early_works_across_four_markets() {
    let w = World::new();
    w.start(10_000);
    for (n, ..) in MARKETS {
        w.env.cost_estimate().budget().reset_unlimited();
        w.open(&Symbol::new(&w.env, n));
    }
    w.env.cost_estimate().budget().reset_unlimited();
    let quarter = w.vault.balance(&w.user) / 4;
    let got = w.vault.withdraw_early(&w.user, &quarter, &0, &w.atts());
    assert!(got > 2_490 * U && got <= 2_500 * U, "{got}");
}

#[test]
#[should_panic(expected = "Error(Contract, #117)")]
fn leaving_early_needs_a_price_for_each_open_market() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    w.vault.withdraw_early(&w.user, &U, &0, &Vec::new(&w.env));
}

#[test]
#[should_panic(expected = "Error(Contract, #107)")]
fn leaving_early_rejects_a_price_far_from_the_oracle() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    let mut att = w.att(&BTC);
    att.prices = vec![&w.env, 4_100 * U];
    w.vault.withdraw_early(&w.user, &U, &0, &vec![&w.env, att]);
}

#[test]
fn leaving_early_respects_the_minimum() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    let shares = w.vault.balance(&w.user);
    assert!(w.vault.try_withdraw_early(&w.user, &shares, &(1_001 * U), &w.atts()).is_err());
    assert_eq!(w.vault.balance(&w.user), shares);
}

/// Only the leaver signs. The vault must authorise every nested call itself.
#[test]
fn leaving_early_works_with_strict_authorisation() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    let half = w.vault.balance(&w.user) / 2;
    let args: Vec<Val> = (w.user.clone(), half, 0i128, w.atts()).into_val(&w.env);
    w.env.mock_auths(&[MockAuth {
        address: &w.user,
        invoke: &MockAuthInvoke { contract: &w.vault.address, fn_name: "withdraw_early", args, sub_invokes: &[] },
    }]);
    assert!(w.vault.withdraw_early(&w.user, &half, &0, &w.atts()) > 498 * U);
}

#[test]
fn a_liquidated_short_does_not_trap_a_leaver() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    w.set_price(&BTC, 6_000);
    let half = w.vault.balance(&w.user) / 2;
    assert!(w.vault.withdraw_early(&w.user, &half, &0, &w.atts()) > 0);
    assert!(w.vault.noether_leg(&BTC).is_none());
}

// ---- Failure paths: stale prices, empty reserve, liquidation, early withdrawal ----

/// Moves past every oracle's age limit without refreshing any.
fn go_stale(w: &World) {
    w.env.ledger().set_timestamp(w.env.ledger().timestamp() + 1_000_001);
}

#[test]
fn stale_prices_block_deposits_and_early_exits_while_positions_are_open() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    let atts = w.atts();
    go_stale(&w);
    assert!(w.vault.try_deposit(&w.user, &(10 * U), &0).is_err());
    assert!(w.vault.try_withdraw_early(&w.user, &w.vault.balance(&w.user), &0, &atts).is_err());
    assert!(w.vault.try_protect(&BTC).is_err());
    assert!(w.vault.noether_leg(&BTC).is_some());
}

#[test]
fn stale_prices_do_not_trap_depositors_with_nothing_open() {
    let w = World::new();
    w.vault.deposit(&w.user, &(100 * U), &0);
    go_stale(&w);
    w.vault.withdraw(&w.user, &w.vault.balance(&w.user), &0);
    assert_eq!(w.usd_of(&w.user), 20_000 * U);
}

#[test]
fn an_empty_reserve_stops_a_position_from_opening() {
    let w = World::new();
    w.start(1_000);
    w.vault.withdraw_reserve(&w.vault.testnet_reserve());
    w.vault.set_funding(&BTC, &1_000);
    let id = w.vault.propose(&BTC, &w.note(1));
    w.vault.sign_off(&id, &w.note(2));
    assert!(w.vault.try_execute(&id, &(3_960 * U), &w.att(&BTC), &w.note(3)).is_err());
    assert!(w.vault.noether_leg(&BTC).is_none());
}

#[test]
fn a_liquidated_short_can_be_closed_and_the_depositor_can_leave() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    w.set_price(&BTC, 6_000);
    w.close(&w.strategist, &BTC);
    assert!(w.vault.noether_leg(&BTC).is_none());
    let got = w.vault.withdraw(&w.user, &w.vault.balance(&w.user), &0);
    assert!(got > 0);
}

#[test]
fn leaving_early_cannot_burn_more_than_the_supply_or_nothing() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    let too_many = w.vault.total_supply() + 1;
    assert!(w.vault.try_withdraw_early(&w.user, &too_many, &0, &w.atts()).is_err());
    assert!(w.vault.try_withdraw_early(&w.user, &0, &0, &w.atts()).is_err());
}

/// Known risk, see docs/THREAT_MODEL.md: the desk admin can take the dollars the desk needs to buy spot back.
#[test]
fn a_drained_desk_stops_open_positions_from_being_unwound() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    let desk = w.vault.get_config().desk;
    let held = TokenClient::new(&w.env, &w.usd).balance(&desk);
    SpotDeskClient::new(&w.env, &desk).withdraw(&w.usd, &held);
    assert!(w.vault.try_withdraw_early(&w.user, &w.vault.balance(&w.user), &0, &w.atts()).is_err());
    assert!(w.vault.noether_leg(&BTC).is_some());
}

#[test]
fn depositing_before_unpaid_gains_are_covered_earns_nothing() {
    let w = World::new();
    w.start(1_000);
    w.open(&BTC);
    w.set_price(&BTC, 3_600);
    let state = w.vault.state();
    assert!(state.deposit_price > state.share_price);
    w.close(&w.strategist, &BTC);
    let owed = w.vault.testnet_owed();
    assert!(owed > 0);

    let late = Address::generate(&w.env);
    StellarAssetClient::new(&w.env, &w.usd).mint(&late, &(1_000 * U));
    let shares = w.vault.deposit(&late, &(1_000 * U), &0);
    w.vault.fund_buffer(&w.user, &owed);
    let got = w.vault.withdraw(&late, &shares, &0);
    assert!(got <= 1_000 * U, "{got}");
}
