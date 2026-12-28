//! The decision hash chain and proposal storage.

use crate::*;

pub(crate) fn seal(env: &Env, kind: Symbol, proposal: u64, symbol: &Symbol, note: &BytesN<32>) {
    let seq: u64 = env.storage().instance().get(&Key::RecordCount).unwrap_or(0) + 1;
    let prev: BytesN<32> = env.storage().instance().get(&Key::Head).unwrap_or(BytesN::from_array(env, &[0; 32]));
    let record = Record {
        seq,
        kind: kind.clone(),
        proposal,
        symbol: symbol.clone(),
        note: note.clone(),
        prev,
        at: env.ledger().timestamp(),
    };
    let head: BytesN<32> = env.crypto().sha256(&record.clone().to_xdr(env)).into();
    let key = Key::Record(seq);
    env.storage().persistent().set(&key, &record);
    env.storage().persistent().extend_ttl(&key, TTL_MIN, TTL_MAX);
    env.storage().instance().set(&Key::RecordCount, &seq);
    env.storage().instance().set(&Key::Head, &head);
    Sealed { kind, symbol: symbol.clone(), seq, proposal, note: note.clone(), head }.publish(env);
}

pub(crate) fn proposal(env: &Env, id: u64) -> Proposal {
    match env.storage().persistent().get(&Key::Proposal(id)) {
        Some(p) => p,
        None => panic_with_error!(env, Error::UnknownProposal),
    }
}
pub(crate) fn save_proposal(env: &Env, p: &Proposal) {
    let key = Key::Proposal(p.id);
    env.storage().persistent().set(&key, p);
    env.storage().persistent().extend_ttl(&key, TTL_MIN, TTL_MAX);
}
