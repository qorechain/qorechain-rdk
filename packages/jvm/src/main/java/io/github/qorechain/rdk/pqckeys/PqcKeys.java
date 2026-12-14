package io.github.qorechain.rdk.pqckeys;

/**
 * Post-quantum key checks the kit runs before it registers a key or seals to one. The chain
 * refuses (pqc code 230) an ML-DSA or ML-KEM public key whose polynomial coefficients are not
 * spread like a real key's: every polynomial must have at least 64 of its 256 coefficients in the
 * middle of the coefficient range. Only the exact key sizes are judged; any other size is refused
 * by the chain's size check, so it reads as "not weak" here.
 */
public final class PqcKeys {
    private PqcKeys() {}

    /** rho (32) + 8 polynomials x 320 bytes. */
    public static final int ML_DSA_87_PUBLIC_KEY_SIZE = 2592;
    /** rho (32) + 6 polynomials x 320 bytes. */
    public static final int ML_DSA_65_PUBLIC_KEY_SIZE = 1952;
    /** 4 x 384 bytes + rho (32). */
    public static final int ML_KEM_1024_PUBLIC_KEY_SIZE = 1568;
    /** How many of a polynomial's 256 coefficients must lie in the middle range. */
    public static final int MIN_MIDDLE_COEFFICIENTS = 64;

    /** The message the kit refuses a weak key with. */
    public static final String WEAK_KEY_MESSAGE =
            "the post-quantum key gives no post-quantum protection (its coefficients are not spread like a real key's); the chain refuses it. Generate a new key pair";

    private static boolean dsaPolyWeak(byte[] pk, int off) {
        int middle = 0;
        for (int i = 0; i < 64; i++) {
            int b0 = pk[off + 5 * i] & 0xFF, b1 = pk[off + 5 * i + 1] & 0xFF, b2 = pk[off + 5 * i + 2] & 0xFF;
            int b3 = pk[off + 5 * i + 3] & 0xFF, b4 = pk[off + 5 * i + 4] & 0xFF;
            int[] cs = {b0 | (b1 & 0x03) << 8, b1 >> 2 | (b2 & 0x0f) << 6, b2 >> 4 | (b3 & 0x3f) << 4, b3 >> 6 | b4 << 2};
            for (int c : cs) {
                if (c >= 64 && c <= 959) {
                    middle++;
                }
            }
        }
        return middle < MIN_MIDDLE_COEFFICIENTS;
    }

    private static boolean kemPolyWeak(byte[] pk, int off) {
        int middle = 0;
        for (int i = 0; i < 128; i++) {
            int b0 = pk[off + 3 * i] & 0xFF, b1 = pk[off + 3 * i + 1] & 0xFF, b2 = pk[off + 3 * i + 2] & 0xFF;
            int[] cs = {b0 | (b1 & 0x0f) << 8, b1 >> 4 | b2 << 4};
            for (int c : cs) {
                if (c >= 208 && c <= 3120) {
                    middle++;
                }
            }
        }
        return middle < MIN_MIDDLE_COEFFICIENTS;
    }

    /** Whether an ML-DSA-87 (or ML-DSA-65) public key has the structure the chain refuses (pqc 230). */
    public static boolean isWeakMlDsaPublicKey(byte[] pk) {
        int polys;
        if (pk == null) {
            return false;
        } else if (pk.length == ML_DSA_87_PUBLIC_KEY_SIZE) {
            polys = 8;
        } else if (pk.length == ML_DSA_65_PUBLIC_KEY_SIZE) {
            polys = 6;
        } else {
            return false;
        }
        for (int k = 0; k < polys; k++) {
            if (dsaPolyWeak(pk, 32 + 320 * k)) {
                return true;
            }
        }
        return false;
    }

    /** Whether an ML-KEM-1024 encapsulation key has the structure the chain refuses (pqc 230). */
    public static boolean isWeakMlKemPublicKey(byte[] pk) {
        if (pk == null || pk.length != ML_KEM_1024_PUBLIC_KEY_SIZE) {
            return false;
        }
        for (int k = 0; k < 4; k++) {
            if (kemPolyWeak(pk, 384 * k)) {
                return true;
            }
        }
        return false;
    }
}
