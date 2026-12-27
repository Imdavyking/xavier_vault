//! The parts of Noether's testnet contracts the vault calls.

use soroban_sdk::{contractclient, contracttype, Address, BytesN, Env, Symbol, Vec};

/// Noether rejects less collateral than this.
pub const MIN_COLLATERAL: i128 = 10 * 10_000_000;
pub const LEVERAGE: u32 = 3;
pub const SHORT: u32 = 1;

#[contracttype]
#[derive(Clone)]
pub struct PriceAttestation {
    pub asset: Symbol,
    pub prices: Vec<i128>,
    pub pubkeys: Vec<BytesN<32>>,
    pub round_id: u64,
    pub sigs: Vec<BytesN<64>>,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone)]
pub struct NoetherLeg {
    pub symbol: Symbol,
    /// Spot units bought to match the short.
    pub units: i128,
    pub position: u64,
    /// Depositor USDC set aside, equal to the Noether USDC spent.
    pub aside: i128,
}

/// Noether's position record. Field names and types must match its contract.
#[contracttype]
#[derive(Clone)]
pub struct Position {
    pub asset: Symbol,
    pub collateral: i128,
    /// Noether's `Direction` enum, which encodes as a u32.
    pub direction: u32,
    pub entry_cumulative_funding: i128,
    pub entry_price: i128,
    pub id: u64,
    pub leverage: u32,
    pub liquidation_price: i128,
    pub margin_mode: u32,
    pub size: i128,
    pub timestamp: u64,
    pub trader: Address,
}

#[contractclient(name = "RouterClient")]
pub trait Router {
    fn open_with_price(
        env: Env,
        trader: Address,
        collateral: i128,
        leverage: u32,
        direction: u32,
        acceptable_price: i128,
        att: PriceAttestation,
    ) -> Position;
    fn close_with_price(env: Env, trader: Address, position_id: u64, acceptable_price: i128, att: PriceAttestation)
        -> i128;
    /// Closes `close_size` of the position's notional. Takes no price limit, so callers
    /// must bound the signed price themselves.
    fn close_partial_with_price(env: Env, trader: Address, position_id: u64, close_size: i128, att: PriceAttestation)
        -> i128;
    fn get_market(env: Env) -> Address;
}

#[contractclient(name = "MarketClient")]
pub trait Market {
    fn get_position(env: Env, position_id: u64) -> Option<Position>;
    fn get_position_equity(env: Env, position_id: u64) -> i128;
    fn add_collateral(env: Env, trader: Address, position_id: u64, amount: i128);
}
