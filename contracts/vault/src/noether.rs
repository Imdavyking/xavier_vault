//! Testnet only: the short leg on Noether, which takes its own USDC.
//!
//! The vault swaps one for one with a reserve it holds. Opening spends Noether
//! USDC and sets aside as much of the depositors' USDC. On close they get back
//! what Noether returned: a loss moves to the reserve owner's buffer, a profit is
//! paid from it, and anything the buffer cannot cover is recorded as owed.

use soroban_sdk::{contractclient, contracttype, Address, BytesN, Env, Map, Symbol, Val, Vec};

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
    ) -> Map<Symbol, Val>;
    fn close_with_price(env: Env, trader: Address, position_id: u64, acceptable_price: i128, att: PriceAttestation)
        -> i128;
    fn get_market(env: Env) -> Address;
}

#[contractclient(name = "MarketClient")]
pub trait Market {
    fn get_position(env: Env, position_id: u64) -> Option<Val>;
    fn get_position_equity(env: Env, position_id: u64) -> i128;
}
