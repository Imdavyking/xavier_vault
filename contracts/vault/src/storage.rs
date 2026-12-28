//! Reads and writes of the vault's state.

use crate::*;

/// The reserve only exists for Noether's testnet USDC, so these calls refuse any other network.
pub(crate) fn require_testnet(env: &Env) {
    if env.ledger().network_id() != BytesN::from_array(env, &TESTNET_NETWORK_ID) {
        panic_with_error!(env, Error::NotTestnet);
    }
}

pub(crate) fn config(env: &Env) -> Config {
    env.storage().instance().extend_ttl(TTL_MIN, TTL_MAX);
    env.storage().instance().get(&Key::Config).unwrap()
}
pub(crate) fn rules(env: &Env) -> Rules {
    env.storage().instance().get(&Key::Rules).unwrap()
}
pub(crate) fn markets(env: &Env) -> Vec<Symbol> {
    env.storage().instance().get(&Key::Markets).unwrap_or(Vec::new(env))
}
pub(crate) fn leg(env: &Env, symbol: &Symbol) -> Option<NoetherLeg> {
    env.storage().instance().get(&Key::Leg(symbol.clone()))
}
pub(crate) fn set_leg(env: &Env, l: &NoetherLeg) {
    env.storage().instance().set(&Key::Leg(l.symbol.clone()), l);
}
pub(crate) fn units(env: &Env, symbol: &Symbol) -> i128 {
    leg(env, symbol).map_or(0, |l| l.units)
}
pub(crate) fn any_open(env: &Env) -> bool {
    markets(env).iter().any(|s| leg(env, &s).is_some())
}
pub(crate) fn supply(env: &Env) -> i128 {
    env.storage().instance().get(&Key::Supply).unwrap_or(0)
}
pub(crate) fn set_supply(env: &Env, v: i128) {
    env.storage().instance().set(&Key::Supply, &v);
}
pub(crate) fn paused(env: &Env) -> bool {
    env.storage().instance().get(&Key::Paused).unwrap_or(false)
}
pub(crate) fn get(env: &Env, key: &Key) -> i128 {
    env.storage().instance().get(key).unwrap_or(0)
}
pub(crate) fn idle(env: &Env, c: &Config) -> i128 {
    TokenClient::new(env, &c.usd).balance(&env.current_contract_address()) - get(env, &Key::Buffer)
}
/// Idle dollars that are not set aside for open shorts.
pub(crate) fn free(env: &Env, c: &Config) -> i128 {
    idle(env, c) - markets(env).iter().filter_map(|s| leg(env, &s)).map(|l| l.aside).sum::<i128>()
}

/// A plain withdrawal pays out dollars only, so no position may be open.
pub(crate) fn require_closed(env: &Env) {
    if any_open(env) {
        panic_with_error!(env, Error::NoetherOpen);
    }
}
