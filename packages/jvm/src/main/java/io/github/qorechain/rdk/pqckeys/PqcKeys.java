package io.github.qorechain.rdk.pqckeys;

import java.nio.charset.StandardCharsets;
import org.bouncycastle.crypto.digests.SHAKEDigest;
import org.bouncycastle.pqc.crypto.mldsa.MLDSAParameters;
import org.bouncycastle.pqc.crypto.mldsa.MLDSAPublicKeyParameters;
import org.bouncycastle.pqc.crypto.mldsa.MLDSASigner;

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

    /** Version 1 of the rule for an ML-DSA-87 (or ML-DSA-65) public key: a polynomial with fewer than 64 coefficients in [64, 959]. */
    public static boolean isWeakMlDsaPublicKeyV1(byte[] pk) {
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

    /** Version 1 of the rule for an ML-KEM-1024 encapsulation key: a t_hat polynomial with fewer than 64 coefficients in [208, 3120]. */
    public static boolean isWeakMlKemPublicKeyV1(byte[] pk) {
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

    // ---- Version 2 ---------------------------------------------------------
    //
    // Adds, per polynomial: ML-DSA t1 needs at least 64 of 256 coefficients in [64, 447] or
    // [576, 959]; ML-DSA-87 keys must not verify the trivial forgery over
    // KEY_STRUCTURE_PROBE_MESSAGE; ML-KEM-1024 t = NTT^-1(t_hat) needs at least 64 coefficients
    // whose centred value exceeds 208 in absolute value.

    /** The fixed message the trivial forgery probe is tried on (pure ML-DSA, empty context). */
    public static final byte[] KEY_STRUCTURE_PROBE_MESSAGE =
            "qorechain pqc key structure probe v2".getBytes(StandardCharsets.US_ASCII);

    private static boolean dsaPolyOutOfBand(byte[] pk, int off) {
        int n = 0;
        for (int i = 0; i < 64; i++) {
            int b0 = pk[off + 5 * i] & 0xFF, b1 = pk[off + 5 * i + 1] & 0xFF, b2 = pk[off + 5 * i + 2] & 0xFF;
            int b3 = pk[off + 5 * i + 3] & 0xFF, b4 = pk[off + 5 * i + 4] & 0xFF;
            int[] cs = {b0 | (b1 & 0x03) << 8, b1 >> 2 | (b2 & 0x0f) << 6, b2 >> 4 | (b3 & 0x3f) << 4, b3 >> 6 | b4 << 2};
            for (int c : cs) {
                if ((c >= 64 && c <= 447) || (c >= 576 && c <= 959)) {
                    n++;
                }
            }
        }
        return n < MIN_MIDDLE_COEFFICIENTS;
    }

    private static final int MLKEM_Q = 3329;

    /** zetas[i] = 17^BitRev7(i) mod q (FIPS 203, Appendix A). */
    private static final int[] MLKEM_ZETAS = new int[128];

    static {
        for (int i = 0; i < 128; i++) {
            int r = 0;
            for (int b = 0; b < 7; b++) {
                if ((i & (1 << b)) != 0) {
                    r |= 1 << (6 - b);
                }
            }
            int v = 1;
            for (int e = 0; e < r; e++) {
                v = v * 17 % MLKEM_Q;
            }
            MLKEM_ZETAS[i] = v;
        }
    }

    /** FIPS 203 Algorithm 10 (NTT^-1), ending with the factor 128^-1 = 3303 mod q. */
    private static void mlkemInvNtt(int[] f) {
        int i = 127;
        for (int len = 2; len <= 128; len <<= 1) {
            for (int start = 0; start < 256; start += 2 * len) {
                int zeta = MLKEM_ZETAS[i--];
                for (int j = start; j < start + len; j++) {
                    int t = f[j];
                    f[j] = (t + f[j + len]) % MLKEM_Q;
                    f[j + len] = zeta * ((f[j + len] + MLKEM_Q - t) % MLKEM_Q) % MLKEM_Q;
                }
            }
        }
        for (int j = 0; j < 256; j++) {
            f[j] = f[j] * 3303 % MLKEM_Q;
        }
    }

    private static boolean kemPolySmallT(byte[] pk, int off) {
        int[] f = new int[256];
        for (int i = 0; i < 128; i++) {
            int b0 = pk[off + 3 * i] & 0xFF, b1 = pk[off + 3 * i + 1] & 0xFF, b2 = pk[off + 3 * i + 2] & 0xFF;
            f[2 * i] = (b0 | (b1 & 0x0f) << 8) % MLKEM_Q;
            f[2 * i + 1] = (b1 >> 4 | b2 << 4) % MLKEM_Q;
        }
        mlkemInvNtt(f);
        int n = 0;
        for (int v : f) {
            int c = v > MLKEM_Q / 2 ? v - MLKEM_Q : v;
            if (c > 208 || c < -208) {
                n++;
            }
        }
        return n < MIN_MIDDLE_COEFFICIENTS;
    }

    private static byte[] shake256(int n, byte[]... parts) {
        SHAKEDigest d = new SHAKEDigest(256);
        for (byte[] p : parts) {
            d.update(p, 0, p.length);
        }
        byte[] out = new byte[n];
        d.doFinal(out, 0, n);
        return out;
    }

    /**
     * The trivial forgery probe signature for an ML-DSA-87 public key over {@code msg} (pure
     * ML-DSA, empty context): c~ = SHAKE256(mu || w1Encode(0)), z = 0, h = 0, 4627 bytes. It never
     * verifies for an honestly generated key.
     */
    public static byte[] trivialForgeryMlDsa87(byte[] publicKey, byte[] msg) {
        byte[] tr = shake256(64, publicKey);
        byte[] mu = shake256(64, tr, new byte[] {0, 0}, msg);
        byte[] cTilde = shake256(64, mu, new byte[8 * 128]);
        byte[] sig = new byte[64 + 7 * 640 + 83];
        System.arraycopy(cTilde, 0, sig, 0, 64);
        // z = 0 packs as gamma1 = 2^19 in 20 bits: the group 00 00 08 00 80.
        for (int i = 64; i < 64 + 7 * 640; i += 5) {
            sig[i + 2] = 0x08;
            sig[i + 4] = (byte) 0x80;
        }
        return sig;
    }

    /** True when the trivial forgery probe verifies against an ML-DSA-87 public key. */
    public static boolean trivialForgeryVerifiesMlDsa87(byte[] publicKey) {
        if (publicKey == null || publicKey.length != ML_DSA_87_PUBLIC_KEY_SIZE) {
            return false;
        }
        try {
            MLDSASigner v = new MLDSASigner();
            v.init(false, new MLDSAPublicKeyParameters(MLDSAParameters.ml_dsa_87, publicKey));
            v.update(KEY_STRUCTURE_PROBE_MESSAGE, 0, KEY_STRUCTURE_PROBE_MESSAGE.length);
            return v.verifySignature(trivialForgeryMlDsa87(publicKey, KEY_STRUCTURE_PROBE_MESSAGE));
        } catch (RuntimeException e) {
            return false;
        }
    }

    /**
     * Whether an ML-DSA-87 (or ML-DSA-65) public key has the structure the chain refuses (pqc 230):
     * rule version 2, which includes version 1. Any other size reads as not weak.
     */
    public static boolean isWeakMlDsaPublicKey(byte[] pk) {
        if (isWeakMlDsaPublicKeyV1(pk)) {
            return true;
        }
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
            if (dsaPolyOutOfBand(pk, 32 + 320 * k)) {
                return true;
            }
        }
        return polys == 8 && trivialForgeryVerifiesMlDsa87(pk);
    }

    /**
     * Whether an ML-KEM-1024 encapsulation key has the structure the chain refuses (pqc 230): rule
     * version 2, which includes version 1. Any other size reads as not weak.
     */
    public static boolean isWeakMlKemPublicKey(byte[] pk) {
        if (isWeakMlKemPublicKeyV1(pk)) {
            return true;
        }
        if (pk == null || pk.length != ML_KEM_1024_PUBLIC_KEY_SIZE) {
            return false;
        }
        for (int k = 0; k < 4; k++) {
            if (kemPolySmallT(pk, 384 * k)) {
                return true;
            }
        }
        return false;
    }
}
