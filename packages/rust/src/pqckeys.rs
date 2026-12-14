//! Post-quantum key checks the kit runs before it registers a key or seals to
//! one. The chain refuses (pqc code 230) an ML-DSA or ML-KEM public key whose
//! polynomial coefficients are not spread like a real key's: every polynomial
//! must have at least 64 of its 256 coefficients in the middle of the
//! coefficient range. Only the exact key sizes are judged; any other size is
//! refused by the chain's size check, so it reads as "not weak" here.

/// rho (32) + 8 polynomials x 320 bytes.
pub const ML_DSA_87_PUBLIC_KEY_SIZE: usize = 2592;
/// rho (32) + 6 polynomials x 320 bytes.
pub const ML_DSA_65_PUBLIC_KEY_SIZE: usize = 1952;
/// 4 x 384 bytes + rho (32).
pub const ML_KEM_1024_PUBLIC_KEY_SIZE: usize = 1568;
/// How many of a polynomial's 256 coefficients must lie in the middle range.
pub const MIN_MIDDLE_COEFFICIENTS: usize = 64;

/// The message the kit refuses a weak key with.
pub const WEAK_PQC_KEY_MESSAGE: &str = "the post-quantum key gives no post-quantum protection (its coefficients are not spread like a real key's); the chain refuses it. Generate a new key pair";

fn dsa_poly_weak(p: &[u8]) -> bool {
    let mut middle = 0usize;
    for i in 0..64 {
        let b: Vec<u32> = p[5 * i..5 * i + 5].iter().map(|x| u32::from(*x)).collect();
        let cs = [
            b[0] | (b[1] & 0x03) << 8,
            b[1] >> 2 | (b[2] & 0x0f) << 6,
            b[2] >> 4 | (b[3] & 0x3f) << 4,
            b[3] >> 6 | b[4] << 2,
        ];
        middle += cs.iter().filter(|c| (64..=959).contains(*c)).count();
    }
    middle < MIN_MIDDLE_COEFFICIENTS
}

fn kem_poly_weak(p: &[u8]) -> bool {
    let mut middle = 0usize;
    for i in 0..128 {
        let (b0, b1, b2) = (
            u32::from(p[3 * i]),
            u32::from(p[3 * i + 1]),
            u32::from(p[3 * i + 2]),
        );
        let cs = [b0 | (b1 & 0x0f) << 8, b1 >> 4 | b2 << 4];
        middle += cs.iter().filter(|c| (208..=3120).contains(*c)).count();
    }
    middle < MIN_MIDDLE_COEFFICIENTS
}

/// Whether an ML-DSA-87 (or ML-DSA-65) public key has the structure the chain
/// refuses with pqc code 230.
pub fn is_weak_ml_dsa_public_key(pk: &[u8]) -> bool {
    let polys = match pk.len() {
        ML_DSA_87_PUBLIC_KEY_SIZE => 8,
        ML_DSA_65_PUBLIC_KEY_SIZE => 6,
        _ => return false,
    };
    (0..polys).any(|k| dsa_poly_weak(&pk[32 + 320 * k..32 + 320 * (k + 1)]))
}

/// Whether an ML-KEM-1024 encapsulation key has the structure the chain
/// refuses with pqc code 230.
pub fn is_weak_ml_kem_public_key(pk: &[u8]) -> bool {
    if pk.len() != ML_KEM_1024_PUBLIC_KEY_SIZE {
        return false;
    }
    (0..4).any(|k| kem_poly_weak(&pk[384 * k..384 * (k + 1)]))
}
