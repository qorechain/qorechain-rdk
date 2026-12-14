//! Post-quantum key checks the kit runs before it registers a key or seals to
//! one: a key whose public vector is all zeros is not a real key, so it is
//! refused here before a fee is paid. Only the exact key sizes are judged; any
//! other size is refused by the chain's size check, so it reads as "not weak".

/// rho (32) + 8 polynomials x 320 bytes.
pub const ML_DSA_87_PUBLIC_KEY_SIZE: usize = 2592;
/// rho (32) + 6 polynomials x 320 bytes.
pub const ML_DSA_65_PUBLIC_KEY_SIZE: usize = 1952;
/// 4 x 384 bytes + rho (32).
pub const ML_KEM_1024_PUBLIC_KEY_SIZE: usize = 1568;

/// The message the kit refuses a key that is not a real key with.
pub const WEAK_PQC_KEY_MESSAGE: &str =
    "the post-quantum key is all zeros, so it is not a real key; the chain refuses it. Generate a new key pair";

/// Whether an ML-DSA-87 (or ML-DSA-65) public key is not a real key (its
/// public vector t1 is all zeros). Any other size returns false.
pub fn is_weak_ml_dsa_public_key(pk: &[u8]) -> bool {
    match pk.len() {
        ML_DSA_87_PUBLIC_KEY_SIZE | ML_DSA_65_PUBLIC_KEY_SIZE => pk[32..].iter().all(|b| *b == 0),
        _ => false,
    }
}

/// Whether an ML-KEM-1024 encapsulation key is not a real key (its public
/// vector is all zeros). Any other size returns false.
pub fn is_weak_ml_kem_public_key(pk: &[u8]) -> bool {
    pk.len() == ML_KEM_1024_PUBLIC_KEY_SIZE && pk[..4 * 384].iter().all(|b| *b == 0)
}
