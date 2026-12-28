//! Stored data, errors and events.

use crate::*;

#[contracttype]
pub(crate) enum Key {
    Config,
    Rules,
    Markets,
    Weight(Symbol),
    Leg(Symbol),
    Funding(Symbol),
    Supply,
    Paused,
    Buffer,
    Owed,
    Proposal(u64),
    ProposalCount,
    Record(u64),
    RecordCount,
    Head,
}

#[contracttype]
#[derive(Clone)]
pub struct Config {
    pub admin: Address,
    pub strategist: Address,
    pub sentinel: Address,
    /// Publishes Noether's funding rates.
    pub publisher: Address,
    pub usd: Address,
    pub oracle: Address,
    pub desk: Address,
    /// Noether's router.
    pub router: Address,
    /// Noether's own USDC.
    pub reserve: Address,
}

#[contracttype]
#[derive(Clone)]
pub struct Rules {
    /// Share of the vault kept in dollars.
    pub buffer_bps: u32,
    /// Short margin as a share of notional. Noether runs at 3x, so this is 3333.
    pub margin_bps: u32,
    /// Below this margin share, `protect` acts.
    pub min_margin_bps: u32,
    /// Funding needed to open or add.
    pub enter_rate_bps: i128,
    /// Funding below which the hedge is unwound.
    pub exit_rate_bps: i128,
    pub slippage_bps: u32,
    /// Largest price move allowed between proposal and execution.
    pub price_band_bps: u32,
    pub proposal_ttl: u64,
    pub max_price_age: u64,
    pub min_deposit: i128,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Status {
    Pending = 0,
    Approved = 1,
    Vetoed = 2,
    Executed = 3,
}

#[contracttype]
#[derive(Clone)]
pub struct Proposal {
    pub id: u64,
    pub symbol: Symbol,
    pub current: i128,
    pub target: i128,
    pub price: i128,
    pub rate_bps: i128,
    pub expires: u64,
    pub adds_risk: bool,
    pub status: Status,
}

#[contracttype]
#[derive(Clone)]
pub struct Record {
    pub seq: u64,
    pub kind: Symbol,
    pub proposal: u64,
    pub symbol: Symbol,
    /// sha256 of the off-chain explanation.
    pub note: BytesN<32>,
    pub prev: BytesN<32>,
    pub at: u64,
}

/// Annual funding in basis points. Positive means longs pay shorts.
#[contracttype]
#[derive(Clone)]
pub struct Funding {
    pub rate_bps: i128,
    pub at: u64,
}

#[contracttype]
#[derive(Clone)]
pub struct MarketView {
    pub symbol: Symbol,
    pub weight_bps: u32,
    pub units: i128,
    pub price: i128,
    pub spot_value: i128,
    pub perp_size: i128,
    pub perp_equity: i128,
    pub perp_pnl: i128,
    pub rate_bps: i128,
    pub target: i128,
}

#[contracttype]
#[derive(Clone)]
pub struct State {
    pub nav: i128,
    pub idle: i128,
    pub supply: i128,
    /// Dollars per xvUSD, 7 decimals.
    pub share_price: i128,
    /// What a new deposit pays per xvUSD; above `share_price` while gains are unpaid.
    pub deposit_price: i128,
    pub paused: bool,
    pub markets: Vec<MarketView>,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadAmount = 101,
    Slippage = 102,
    Paused = 103,
    NothingToDo = 104,
    NotApproved = 105,
    Expired = 106,
    PriceMoved = 107,
    BadStatus = 108,
    UnknownProposal = 109,
    BadRules = 110,
    Healthy = 111,
    NotGuardian = 112,
    NoetherOpen = 113,
    ReserveShort = 114,
    Locked = 115,
    UnknownMarket = 116,
    MissingPrice = 117,
    NotTestnet = 118,
}

#[contractevent]
pub struct Deposit {
    #[topic]
    pub from: Address,
    pub amount: i128,
    pub shares: i128,
}

#[contractevent]
pub struct Withdraw {
    #[topic]
    pub from: Address,
    pub amount: i128,
    pub shares: i128,
}

#[contractevent]
pub struct Sealed {
    #[topic]
    pub kind: Symbol,
    #[topic]
    pub symbol: Symbol,
    pub seq: u64,
    pub proposal: u64,
    pub note: BytesN<32>,
    pub head: BytesN<32>,
}
