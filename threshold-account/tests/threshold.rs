//! Verifies signatures produced by services/src/pq.ts and frost.ts against the Soroban host.
use soroban_sdk::{
    auth::Context,
    contract, contractimpl,
    testutils::Ledger,
    vec,
    xdr::{Limits, ReadXdr, SorobanAuthorizationEntry},
    Address, Bytes, BytesN, Env, IntoVal, InvokeError, String, Val,
};
use xavier_threshold_account::{Error, Keys, Signature, ThresholdAccount, ThresholdAccountClient};

/// Stands in for a vault function guarded by `role.require_auth()`.
#[contract]
struct Target;

#[contractimpl]
impl Target {
    pub fn act(_env: Env, role: Address) {
        role.require_auth();
    }
}

fn unhex(s: &str) -> std::vec::Vec<u8> {
    let s = s.trim();
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
}

fn fixed<const N: usize>(env: &Env, s: &str) -> BytesN<N> {
    BytesN::from_array(env, &unhex(s).try_into().unwrap())
}

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!("fixtures/", $name))
    };
}

fn address(env: &Env, s: &str) -> Address {
    Address::from_string(&String::from_str(env, s.trim()))
}

fn setup() -> (Env, Address) {
    let env = Env::default();
    // sha256("Test SDF Network ; September 2015")
    let network: BytesN<32> = env
        .crypto()
        .sha256(&Bytes::from_slice(&env, b"Test SDF Network ; September 2015"))
        .into();
    env.ledger().set_network_id(network.to_array());
    let account = address(&env, fixture!("account.txt"));
    let keys = Keys {
        ed25519: fixed(&env, fixture!("ed25519_pk.hex")),
        ml_dsa: fixed(&env, fixture!("ml_dsa_pk.hex")),
        threshold: fixed(&env, fixture!("threshold_pk.hex")),
    };
    env.register_at(&account, ThresholdAccount, (keys,));
    (env, account)
}

fn good(env: &Env) -> Signature {
    Signature {
        ed25519: fixed(env, fixture!("ed25519_sig.hex")),
        ml_dsa: fixed(env, fixture!("ml_dsa_sig.hex")),
        threshold: fixed(env, fixture!("threshold_sig.hex")),
    }
}

fn check(env: &Env, account: &Address, payload: &BytesN<32>, signature: Val) -> Result<(), Result<Error, InvokeError>> {
    env.try_invoke_contract_check_auth::<Error>(account, payload, signature, &vec![env] as &soroban_sdk::Vec<Context>)
}

fn flip<const N: usize>(env: &Env, value: &BytesN<N>) -> BytesN<N> {
    let mut a = value.to_array();
    a[N / 2] ^= 1;
    BytesN::from_array(env, &a)
}

#[test]
fn accepts_all_three_signatures() {
    let (env, account) = setup();
    let payload = fixed(&env, fixture!("payload.hex"));
    assert_eq!(check(&env, &account, &payload, good(&env).into_val(&env)), Ok(()));
    let r = env.cost_estimate().resources();
    std::println!("check_auth: {} instructions, {} bytes memory (host work only)", r.instructions, r.mem_bytes);
}

#[test]
fn rejects_a_bad_ml_dsa_signature() {
    let (env, account) = setup();
    let payload = fixed(&env, fixture!("payload.hex"));
    let mut s = good(&env);
    s.ml_dsa = flip(&env, &s.ml_dsa);
    assert!(check(&env, &account, &payload, s.into_val(&env)).is_err());
}

#[test]
fn rejects_a_bad_ed25519_signature() {
    let (env, account) = setup();
    let payload = fixed(&env, fixture!("payload.hex"));
    let mut s = good(&env);
    s.ed25519 = flip(&env, &s.ed25519);
    assert!(check(&env, &account, &payload, s.into_val(&env)).is_err());
}

/// What a holder of MASTER_SECRET alone can produce.
#[test]
fn rejects_the_master_derived_pair_alone() {
    let (env, account) = setup();
    let target = address(&env, fixture!("target.txt"));
    env.register_at(&target, Target, ());
    let client = TargetClient::new(&env, &target);
    for entry in [fixture!("pair_auth_v1.hex"), fixture!("pair_auth_v2.hex")] {
        env.set_auths(&[SorobanAuthorizationEntry::from_xdr(unhex(entry), Limits::none()).unwrap()]);
        assert!(client.try_act(&account).is_err());
    }
}

#[test]
fn rejects_a_bad_or_foreign_threshold_signature() {
    let (env, account) = setup();
    let payload = fixed(&env, fixture!("payload.hex"));
    let mut s = good(&env);
    s.threshold = flip(&env, &s.threshold);
    assert!(check(&env, &account, &payload, s.into_val(&env)).is_err());
    let mut s = good(&env);
    s.threshold = fixed(&env, fixture!("other_group_sig.hex"));
    assert!(check(&env, &account, &payload, s.into_val(&env)).is_err());
}

#[test]
fn rejects_another_payload() {
    let (env, account) = setup();
    let payload: BytesN<32> = fixed(&env, fixture!("payload.hex"));
    assert!(check(&env, &account, &flip(&env, &payload), good(&env).into_val(&env)).is_err());
}

#[test]
fn require_auth_accepts_entries_signed_by_the_services() {
    for entry in [fixture!("auth_v1.hex"), fixture!("auth_v2.hex")] {
        let (env, account) = setup();
        let target = address(&env, fixture!("target.txt"));
        env.register_at(&target, Target, ());
        let client = TargetClient::new(&env, &target);
        assert!(client.try_act(&account).is_err(), "no signature must fail");
        env.set_auths(&[SorobanAuthorizationEntry::from_xdr(unhex(entry), Limits::none()).unwrap()]);
        client.act(&account);
        assert!(client.try_act(&account).is_err(), "a replayed entry must fail");
    }
}

#[test]
fn rotate_needs_the_accounts_authorization() {
    let (env, account) = setup();
    let client = ThresholdAccountClient::new(&env, &account);
    let keys = client.keys();
    assert!(client.try_rotate(&keys).is_err());
}
