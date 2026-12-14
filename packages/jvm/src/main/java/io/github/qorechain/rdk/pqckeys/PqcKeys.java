package io.github.qorechain.rdk.pqckeys;

/**
 * Post-quantum key checks the kit runs before it registers a key or seals to one: a key whose
 * public vector is all zeros is not a real key, so it is refused here before a fee is paid. Only
 * the exact key sizes are judged; any other size is refused by the chain's size check, so it reads
 * as "not weak" here.
 */
public final class PqcKeys {
    private PqcKeys() {}

    /** rho (32) + 8 polynomials x 320 bytes. */
    public static final int ML_DSA_87_PUBLIC_KEY_SIZE = 2592;
    /** rho (32) + 6 polynomials x 320 bytes. */
    public static final int ML_DSA_65_PUBLIC_KEY_SIZE = 1952;
    /** 4 x 384 bytes + rho (32). */
    public static final int ML_KEM_1024_PUBLIC_KEY_SIZE = 1568;

    /** The message the kit refuses a key that is not a real key with. */
    public static final String WEAK_KEY_MESSAGE =
            "the post-quantum key is all zeros, so it is not a real key; the chain refuses it. Generate a new key pair";

    private static boolean allZero(byte[] b, int from, int to) {
        for (int i = from; i < to; i++) {
            if (b[i] != 0) {
                return false;
            }
        }
        return true;
    }

    /** Whether an ML-DSA-87 (or ML-DSA-65) public key is not a real key (its public vector t1 is all zeros). */
    public static boolean isWeakMlDsaPublicKey(byte[] pk) {
        if (pk == null || (pk.length != ML_DSA_87_PUBLIC_KEY_SIZE && pk.length != ML_DSA_65_PUBLIC_KEY_SIZE)) {
            return false;
        }
        return allZero(pk, 32, pk.length);
    }

    /** Whether an ML-KEM-1024 encapsulation key is not a real key (its public vector is all zeros). */
    public static boolean isWeakMlKemPublicKey(byte[] pk) {
        if (pk == null || pk.length != ML_KEM_1024_PUBLIC_KEY_SIZE) {
            return false;
        }
        return allZero(pk, 0, 4 * 384);
    }
}
