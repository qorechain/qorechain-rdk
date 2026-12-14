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

/// Version 1 of the rule for an ML-DSA-87 (or ML-DSA-65) public key: a
/// polynomial with fewer than 64 coefficients in [64, 959].
pub fn is_weak_ml_dsa_public_key_v1(pk: &[u8]) -> bool {
    let polys = match pk.len() {
        ML_DSA_87_PUBLIC_KEY_SIZE => 8,
        ML_DSA_65_PUBLIC_KEY_SIZE => 6,
        _ => return false,
    };
    (0..polys).any(|k| dsa_poly_weak(&pk[32 + 320 * k..32 + 320 * (k + 1)]))
}

/// Version 1 of the rule for an ML-KEM-1024 encapsulation key: a t_hat
/// polynomial with fewer than 64 coefficients in [208, 3120].
pub fn is_weak_ml_kem_public_key_v1(pk: &[u8]) -> bool {
    if pk.len() != ML_KEM_1024_PUBLIC_KEY_SIZE {
        return false;
    }
    (0..4).any(|k| kem_poly_weak(&pk[384 * k..384 * (k + 1)]))
}

// ---- Version 2 --------------------------------------------------------------
//
// Adds, per polynomial: ML-DSA t1 needs at least 64 of 256 coefficients in
// [64, 447] or [576, 959]; ML-DSA-87 keys must not verify the trivial forgery
// over KEY_STRUCTURE_PROBE_MESSAGE; ML-KEM-1024 t = NTT^-1(t_hat) needs at
// least 64 coefficients whose centred value exceeds 208 in absolute value.

/// The fixed message the trivial forgery probe is tried on (pure ML-DSA,
/// empty context).
pub const KEY_STRUCTURE_PROBE_MESSAGE: &[u8] = b"qorechain pqc key structure probe v2";

fn dsa_poly_out_of_band(p: &[u8]) -> bool {
    let mut n = 0usize;
    for i in 0..64 {
        let b: Vec<u32> = p[5 * i..5 * i + 5].iter().map(|x| u32::from(*x)).collect();
        let cs = [
            b[0] | (b[1] & 0x03) << 8,
            b[1] >> 2 | (b[2] & 0x0f) << 6,
            b[2] >> 4 | (b[3] & 0x3f) << 4,
            b[3] >> 6 | b[4] << 2,
        ];
        n += cs
            .iter()
            .filter(|c| (64..=447).contains(*c) || (576..=959).contains(*c))
            .count();
    }
    n < MIN_MIDDLE_COEFFICIENTS
}

const MLKEM_Q: u32 = 3329;

/// zetas[i] = 17^BitRev7(i) mod q (FIPS 203, Appendix A).
fn mlkem_zetas() -> [u32; 128] {
    let mut z = [0u32; 128];
    for (i, zi) in z.iter_mut().enumerate() {
        let r = (i as u8).reverse_bits() >> 1;
        let mut v = 1u32;
        for _ in 0..r {
            v = v * 17 % MLKEM_Q;
        }
        *zi = v;
    }
    z
}

/// FIPS 203 Algorithm 10 (NTT^-1), ending with the factor 128^-1 = 3303 mod q.
fn mlkem_inv_ntt(f: &mut [u32; 256]) {
    let zetas = mlkem_zetas();
    let mut i = 127usize;
    let mut len = 2usize;
    while len <= 128 {
        let mut start = 0usize;
        while start < 256 {
            let zeta = zetas[i];
            i = i.wrapping_sub(1);
            for j in start..start + len {
                let t = f[j];
                f[j] = (t + f[j + len]) % MLKEM_Q;
                f[j + len] = zeta * ((f[j + len] + MLKEM_Q - t) % MLKEM_Q) % MLKEM_Q;
            }
            start += 2 * len;
        }
        len <<= 1;
    }
    for x in f.iter_mut() {
        *x = *x * 3303 % MLKEM_Q;
    }
}

fn kem_poly_small_t(p: &[u8]) -> bool {
    let mut f = [0u32; 256];
    for i in 0..128 {
        let (b0, b1, b2) = (
            u32::from(p[3 * i]),
            u32::from(p[3 * i + 1]),
            u32::from(p[3 * i + 2]),
        );
        f[2 * i] = (b0 | (b1 & 0x0f) << 8) % MLKEM_Q;
        f[2 * i + 1] = (b1 >> 4 | b2 << 4) % MLKEM_Q;
    }
    mlkem_inv_ntt(&mut f);
    let n = f
        .iter()
        .filter(|v| {
            let c = if **v > MLKEM_Q / 2 {
                **v as i64 - MLKEM_Q as i64
            } else {
                **v as i64
            };
            !(-208..=208).contains(&c)
        })
        .count();
    n < MIN_MIDDLE_COEFFICIENTS
}

fn shake256(n: usize, parts: &[&[u8]]) -> Vec<u8> {
    use sha3::digest::{ExtendableOutput, Update, XofReader};
    let mut h = sha3::Shake256::default();
    for p in parts {
        h.update(p);
    }
    let mut out = vec![0u8; n];
    h.finalize_xof().read(&mut out);
    out
}

/// The trivial forgery probe signature for an ML-DSA-87 public key over `msg`
/// (pure ML-DSA, empty context): c~ = SHAKE256(mu || w1Encode(0)), z = 0,
/// h = 0, 4627 bytes. It never verifies for an honestly generated key.
pub fn trivial_forgery_ml_dsa_87(public_key: &[u8], msg: &[u8]) -> Vec<u8> {
    let tr = shake256(64, &[public_key]);
    let mu = shake256(64, &[&tr, &[0, 0], msg]);
    let c_tilde = shake256(64, &[&mu, &[0u8; 8 * 128]]);
    let mut sig = vec![0u8; 64 + 7 * 640 + 83];
    sig[..64].copy_from_slice(&c_tilde);
    // z = 0 packs as gamma1 = 2^19 in 20 bits: the group 00 00 08 00 80.
    let mut i = 64;
    while i < 64 + 7 * 640 {
        sig[i + 2] = 0x08;
        sig[i + 4] = 0x80;
        i += 5;
    }
    sig
}

/// True when the trivial forgery probe verifies against an ML-DSA-87 public key.
pub fn trivial_forgery_verifies_ml_dsa_87(public_key: &[u8]) -> bool {
    use fips204::traits::{SerDes, Verifier};
    let Ok(pk_bytes) = <[u8; ML_DSA_87_PUBLIC_KEY_SIZE]>::try_from(public_key) else {
        return false;
    };
    let forgery = trivial_forgery_ml_dsa_87(public_key, KEY_STRUCTURE_PROBE_MESSAGE);
    let Ok(sig) = <[u8; 4627]>::try_from(forgery.as_slice()) else {
        return false;
    };
    match fips204::ml_dsa_87::PublicKey::try_from_bytes(pk_bytes) {
        Ok(pk) => pk.verify(KEY_STRUCTURE_PROBE_MESSAGE, &sig, &[]),
        Err(_) => false,
    }
}

/// Whether an ML-DSA-87 (or ML-DSA-65) public key has the structure the chain
/// refuses with pqc code 230 (rule version 2, which includes version 1). Any
/// other size returns false.
pub fn is_weak_ml_dsa_public_key(pk: &[u8]) -> bool {
    if is_weak_ml_dsa_public_key_v1(pk) {
        return true;
    }
    let polys = match pk.len() {
        ML_DSA_87_PUBLIC_KEY_SIZE => 8,
        ML_DSA_65_PUBLIC_KEY_SIZE => 6,
        _ => return false,
    };
    if (0..polys).any(|k| dsa_poly_out_of_band(&pk[32 + 320 * k..32 + 320 * (k + 1)])) {
        return true;
    }
    polys == 8 && trivial_forgery_verifies_ml_dsa_87(pk)
}

/// Whether an ML-KEM-1024 encapsulation key has the structure the chain
/// refuses with pqc code 230 (rule version 2, which includes version 1). Any
/// other size returns false.
pub fn is_weak_ml_kem_public_key(pk: &[u8]) -> bool {
    if is_weak_ml_kem_public_key_v1(pk) {
        return true;
    }
    pk.len() == ML_KEM_1024_PUBLIC_KEY_SIZE
        && (0..4).any(|k| kem_poly_small_t(&pk[384 * k..384 * (k + 1)]))
}
