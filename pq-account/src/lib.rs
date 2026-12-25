//! Hybrid account for a vault role. An authorization is valid only when both an
//! Ed25519 signature and an ML-DSA-65 (FIPS 204) signature over the same payload
//! verify, so forging it means breaking both schemes.
#![no_std]

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    panic_with_error, Bytes, BytesN, Env, Vec,
};

/// FIPS 204 domain separation string. The off-chain signer must use the same one.
const CONTEXT: &[u8] = b"xavier-pq-v1";
const DAY: u32 = 17_280;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    NotInitialized = 1,
}

#[contracttype]
#[derive(Clone)]
pub struct Keys {
    pub ed25519: BytesN<32>,
    pub ml_dsa: BytesN<1952>,
}

#[contracttype]
#[derive(Clone)]
pub struct Signature {
    pub ed25519: BytesN<64>,
    pub ml_dsa: BytesN<3309>,
}

#[contracttype]
enum DataKey {
    Keys,
}

#[contract]
pub struct PqAccount;

#[contractimpl]
impl PqAccount {
    pub fn __constructor(env: Env, keys: Keys) {
        env.storage().instance().set(&DataKey::Keys, &keys);
    }

    /// Replaces both public keys. Needs a hybrid signature from the current pair.
    pub fn rotate(env: Env, keys: Keys) {
        env.current_contract_address().require_auth();
        env.storage().instance().set(&DataKey::Keys, &keys);
    }

    pub fn keys(env: Env) -> Keys {
        read_keys(&env)
    }
}

fn read_keys(env: &Env) -> Keys {
    env.storage()
        .instance()
        .get(&DataKey::Keys)
        .unwrap_or_else(|| panic_with_error!(env, Error::NotInitialized))
}

#[contractimpl]
impl CustomAccountInterface for PqAccount {
    type Signature = Signature;
    type Error = Error;

    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signature: Signature,
        _auth_contexts: Vec<Context>,
    ) -> Result<(), Error> {
        let keys = read_keys(&env);
        let payload: Bytes = signature_payload.into();
        // Both calls trap on a bad signature.
        env.crypto()
            .ed25519_verify(&keys.ed25519, &payload, &signature.ed25519);
        env.crypto().ml_dsa_65_verify(
            &keys.ml_dsa,
            &payload,
            &signature.ml_dsa,
            &Bytes::from_slice(&env, CONTEXT),
        );
        env.storage().instance().extend_ttl(30 * DAY, 60 * DAY);
        Ok(())
    }
}
