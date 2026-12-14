import { shake256 } from "@noble/hashes/sha3";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";

/**
 * Post-quantum key checks the kit runs before it registers a key or seals to
 * one: the chain's key structure rule, version 2 (which includes version 1).
 *
 * The chain refuses (pqc code 230) an ML-DSA or ML-KEM public key whose
 * polynomial coefficients are not spread like a real key's: every polynomial
 * of the key must have at least 64 of its 256 coefficients in the middle of
 * the coefficient range. A key that fails gives no post-quantum protection,
 * whoever made it. The same rule runs here, so such a key is caught before a
 * fee is paid, and the kit never encrypts to one.
 *
 * Only the exact key sizes are judged. A key of any other size is refused by
 * the chain's size check, so it reads as "not weak" here.
 */

/** ML-DSA-87 public key size in bytes: rho (32) + 8 polynomials x 320 bytes. */
export const ML_DSA_87_PUBLIC_KEY_SIZE = 2592;
/** ML-DSA-65 public key size in bytes: rho (32) + 6 polynomials x 320 bytes. */
export const ML_DSA_65_PUBLIC_KEY_SIZE = 1952;
/** ML-KEM-1024 encapsulation key size in bytes: 4 x 384 bytes + rho (32). */
export const ML_KEM_1024_PUBLIC_KEY_SIZE = 1568;
/** How many of a polynomial's 256 coefficients must lie in the middle range. */
export const MIN_MIDDLE_COEFFICIENTS = 64;

const N = 256;

function dsaPolyWeak(p: Uint8Array): boolean {
  // 10-bit coefficients, 4 per 5 bytes; middle range [64, 959].
  let middle = 0;
  for (let i = 0; i < N / 4; i++) {
    const b = p.subarray(5 * i, 5 * i + 5);
    const c = [
      b[0] | ((b[1] & 0x03) << 8),
      (b[1] >> 2) | ((b[2] & 0x0f) << 6),
      (b[2] >> 4) | ((b[3] & 0x3f) << 4),
      (b[3] >> 6) | (b[4] << 2),
    ];
    for (const x of c) if (x >= 64 && x <= 959) middle++;
  }
  return middle < MIN_MIDDLE_COEFFICIENTS;
}

function kemPolyWeak(p: Uint8Array): boolean {
  // 12-bit coefficients, 2 per 3 bytes; middle range [208, 3120].
  let middle = 0;
  for (let i = 0; i < N / 2; i++) {
    const b0 = p[3 * i];
    const b1 = p[3 * i + 1];
    const b2 = p[3 * i + 2];
    const c0 = b0 | ((b1 & 0x0f) << 8);
    const c1 = (b1 >> 4) | (b2 << 4);
    if (c0 >= 208 && c0 <= 3120) middle++;
    if (c1 >= 208 && c1 <= 3120) middle++;
  }
  return middle < MIN_MIDDLE_COEFFICIENTS;
}

/**
 * Version 1 of the rule for an ML-DSA-87 (or ML-DSA-65) public key: some
 * polynomial has fewer than 64 coefficients in [64, 959]. Any other size
 * returns false.
 */
export function isWeakMlDsaPublicKeyV1(pk: Uint8Array): boolean {
  let polys: number;
  if (pk.length === ML_DSA_87_PUBLIC_KEY_SIZE) polys = 8;
  else if (pk.length === ML_DSA_65_PUBLIC_KEY_SIZE) polys = 6;
  else return false;
  for (let k = 0; k < polys; k++) {
    if (dsaPolyWeak(pk.subarray(32 + 320 * k, 32 + 320 * (k + 1)))) return true;
  }
  return false;
}

/**
 * Version 1 of the rule for an ML-KEM-1024 encapsulation key: some polynomial
 * of t_hat has fewer than 64 coefficients in [208, 3120]. Any other size
 * returns false.
 */
export function isWeakMlKemPublicKeyV1(pk: Uint8Array): boolean {
  if (pk.length !== ML_KEM_1024_PUBLIC_KEY_SIZE) return false;
  for (let k = 0; k < 4; k++) {
    if (kemPolyWeak(pk.subarray(384 * k, 384 * (k + 1)))) return true;
  }
  return false;
}

// ---- Version 2 ----------------------------------------------------------
//
// Adds, per polynomial: ML-DSA t1 needs at least 64 of 256 coefficients in
// [64, 447] or [576, 959]; ML-DSA-87 keys must not verify the trivial forgery
// over KEY_STRUCTURE_PROBE_MESSAGE; ML-KEM-1024 t = NTT^-1(t_hat) needs at
// least 64 coefficients whose centred value exceeds 208 in absolute value.

/** The fixed message the trivial forgery probe is tried on (pure ML-DSA, empty context). */
export const KEY_STRUCTURE_PROBE_MESSAGE: Uint8Array = new TextEncoder().encode("qorechain pqc key structure probe v2");

function t1Coeffs(p: Uint8Array): number[] {
  const out: number[] = [];
  for (let i = 0; i < N / 4; i++) {
    const b = p.subarray(5 * i, 5 * i + 5);
    out.push(
      b[0] | ((b[1] & 0x03) << 8),
      (b[1] >> 2) | ((b[2] & 0x0f) << 6),
      (b[2] >> 4) | ((b[3] & 0x3f) << 4),
      (b[3] >> 6) | (b[4] << 2),
    );
  }
  return out;
}

function dsaPolyOutOfBand(p: Uint8Array): boolean {
  let n = 0;
  for (const v of t1Coeffs(p)) if ((v >= 64 && v <= 447) || (v >= 576 && v <= 959)) n++;
  return n < MIN_MIDDLE_COEFFICIENTS;
}

const MLKEM_Q = 3329;
// zetas[i] = 17^BitRev7(i) mod q (FIPS 203, Appendix A).
const MLKEM_ZETAS: number[] = (() => {
  const z: number[] = [];
  for (let i = 0; i < 128; i++) {
    let r = 0;
    for (let b = 0; b < 7; b++) if (i & (1 << b)) r |= 1 << (6 - b);
    let v = 1;
    for (let e = 0; e < r; e++) v = (v * 17) % MLKEM_Q;
    z.push(v);
  }
  return z;
})();

/** FIPS 203 Algorithm 10 (NTT^-1), ending with the factor 128^-1 = 3303 mod q. */
function mlkemInvNtt(f: number[]): void {
  let i = 127;
  for (let len = 2; len <= 128; len <<= 1) {
    for (let start = 0; start < N; start += 2 * len) {
      const zeta = MLKEM_ZETAS[i--];
      for (let j = start; j < start + len; j++) {
        const t = f[j];
        f[j] = (t + f[j + len]) % MLKEM_Q;
        f[j + len] = (zeta * ((f[j + len] + MLKEM_Q - t) % MLKEM_Q)) % MLKEM_Q;
      }
    }
  }
  for (let j = 0; j < N; j++) f[j] = (f[j] * 3303) % MLKEM_Q;
}

function kemPolySmallT(p: Uint8Array): boolean {
  const f: number[] = [];
  for (let i = 0; i < N / 2; i++) {
    const b0 = p[3 * i];
    const b1 = p[3 * i + 1];
    const b2 = p[3 * i + 2];
    f.push((b0 | ((b1 & 0x0f) << 8)) % MLKEM_Q, ((b1 >> 4) | (b2 << 4)) % MLKEM_Q);
  }
  mlkemInvNtt(f);
  let n = 0;
  for (const v of f) {
    const c = v > MLKEM_Q / 2 ? v - MLKEM_Q : v;
    if (c > 208 || c < -208) n++;
  }
  return n < MIN_MIDDLE_COEFFICIENTS;
}

function shake(n: number, ...parts: Uint8Array[]): Uint8Array {
  let len = 0;
  for (const p of parts) len += p.length;
  const buf = new Uint8Array(len);
  let off = 0;
  for (const p of parts) {
    buf.set(p, off);
    off += p.length;
  }
  return shake256(buf, { dkLen: n });
}

/**
 * The trivial forgery probe signature for an ML-DSA-87 public key over `msg`
 * (pure ML-DSA, empty context): c~ = SHAKE256(mu || w1Encode(0)), z = 0,
 * h = 0, 4627 bytes. It never verifies for an honestly generated key.
 */
export function trivialForgeryMlDsa87(publicKey: Uint8Array, msg: Uint8Array): Uint8Array {
  const tr = shake(64, publicKey);
  const mu = shake(64, tr, new Uint8Array([0, 0]), msg);
  const cTilde = shake(64, mu, new Uint8Array(8 * 128));
  const sig = new Uint8Array(64 + 7 * 640 + 83);
  sig.set(cTilde, 0);
  // z = 0 packs as gamma1 = 2^19 in 20 bits: the group 00 00 08 00 80.
  for (let i = 64; i < 64 + 7 * 640; i += 5) {
    sig[i + 2] = 0x08;
    sig[i + 4] = 0x80;
  }
  return sig;
}

/** True when the trivial forgery probe verifies against an ML-DSA-87 public key. */
export function trivialForgeryVerifiesMlDsa87(publicKey: Uint8Array): boolean {
  if (publicKey.length !== ML_DSA_87_PUBLIC_KEY_SIZE) return false;
  try {
    return ml_dsa87.verify(trivialForgeryMlDsa87(publicKey, KEY_STRUCTURE_PROBE_MESSAGE), KEY_STRUCTURE_PROBE_MESSAGE, publicKey);
  } catch {
    return false;
  }
}

/**
 * Whether an ML-DSA-87 (or ML-DSA-65) public key has the structure the chain
 * refuses with pqc code 230 (rule version 2, which includes version 1). Any
 * other size returns false.
 */
export function isWeakMlDsaPublicKey(pk: Uint8Array): boolean {
  if (isWeakMlDsaPublicKeyV1(pk)) return true;
  let polys: number;
  if (pk.length === ML_DSA_87_PUBLIC_KEY_SIZE) polys = 8;
  else if (pk.length === ML_DSA_65_PUBLIC_KEY_SIZE) polys = 6;
  else return false;
  for (let k = 0; k < polys; k++) {
    if (dsaPolyOutOfBand(pk.subarray(32 + 320 * k, 32 + 320 * (k + 1)))) return true;
  }
  return polys === 8 && trivialForgeryVerifiesMlDsa87(pk);
}

/**
 * Whether an ML-KEM-1024 encapsulation key has the structure the chain
 * refuses with pqc code 230 (rule version 2, which includes version 1). Any
 * other size returns false.
 */
export function isWeakMlKemPublicKey(pk: Uint8Array): boolean {
  if (isWeakMlKemPublicKeyV1(pk)) return true;
  if (pk.length !== ML_KEM_1024_PUBLIC_KEY_SIZE) return false;
  for (let k = 0; k < 4; k++) {
    if (kemPolySmallT(pk.subarray(384 * k, 384 * (k + 1)))) return true;
  }
  return false;
}

/** Throw before a key the chain would refuse is registered or used. */
export function assertPqcKeyStructure(pk: Uint8Array, kind: "ml-dsa" | "ml-kem", what = "public key"): void {
  const weak = kind === "ml-dsa" ? isWeakMlDsaPublicKey(pk) : isWeakMlKemPublicKey(pk);
  if (weak) {
    throw new Error(
      `the ${kind === "ml-dsa" ? "ML-DSA" : "ML-KEM"} ${what} gives no post-quantum protection ` +
        "(its coefficients are not spread like a real key's); the chain refuses it. Generate a new key pair.",
    );
  }
}
