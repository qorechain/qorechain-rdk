/**
 * Post-quantum key checks the kit runs before it registers a key or seals to
 * one.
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
 * Whether an ML-DSA-87 (or ML-DSA-65) public key has the structure the chain
 * refuses with pqc code 230. Any other size returns false.
 */
export function isWeakMlDsaPublicKey(pk: Uint8Array): boolean {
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
 * Whether an ML-KEM-1024 encapsulation key has the structure the chain
 * refuses with pqc code 230. Any other size returns false.
 */
export function isWeakMlKemPublicKey(pk: Uint8Array): boolean {
  if (pk.length !== ML_KEM_1024_PUBLIC_KEY_SIZE) return false;
  for (let k = 0; k < 4; k++) {
    if (kemPolyWeak(pk.subarray(384 * k, 384 * (k + 1)))) return true;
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
