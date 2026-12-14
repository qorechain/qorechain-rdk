/**
 * Post-quantum key checks the kit runs before it registers a key or seals to
 * one: a key whose public vector is all zeros is not a real key, so it is
 * refused here before a fee is paid, and the kit never encrypts to one.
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

function allZero(b: Uint8Array): boolean {
  for (const x of b) if (x !== 0) return false;
  return true;
}

/**
 * Whether an ML-DSA-87 (or ML-DSA-65) public key is not a real key (its
 * public vector t1 is all zeros). Any other size returns false.
 */
export function isWeakMlDsaPublicKey(pk: Uint8Array): boolean {
  if (pk.length !== ML_DSA_87_PUBLIC_KEY_SIZE && pk.length !== ML_DSA_65_PUBLIC_KEY_SIZE) return false;
  return allZero(pk.subarray(32));
}

/**
 * Whether an ML-KEM-1024 encapsulation key is not a real key (its public
 * vector is all zeros). Any other size returns false.
 */
export function isWeakMlKemPublicKey(pk: Uint8Array): boolean {
  if (pk.length !== ML_KEM_1024_PUBLIC_KEY_SIZE) return false;
  return allZero(pk.subarray(0, 4 * 384));
}

/** Throw before a key that is not a real key is registered or used. */
export function assertPqcKeyStructure(pk: Uint8Array, kind: "ml-dsa" | "ml-kem", what = "public key"): void {
  const weak = kind === "ml-dsa" ? isWeakMlDsaPublicKey(pk) : isWeakMlKemPublicKey(pk);
  if (weak) {
    throw new Error(
      `the ${kind === "ml-dsa" ? "ML-DSA" : "ML-KEM"} ${what} is all zeros, so it is not a real key; ` +
        "the chain refuses it. Generate a new key pair.",
    );
  }
}
