package io.github.qorechain.rdk.tx;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

/**
 * Resend-after-halt guard. A broadcast whose outcome is unknown (timeout, connection lost, 5xx)
 * may still have reached the mempool and be included once the chain resumes. Before resending,
 * look the tx up by hash and check whether the account sequence it was signed with has been used.
 */
public final class Resend {
    private Resend() {}

    /** What a resend check decided. */
    public enum Status {
        /** The tx is on chain: do not resend. */
        INCLUDED,
        /** The signed sequence was used by another tx: do not resend this one. */
        SEQUENCE_USED,
        /** Not found and the sequence is still free: resending is safe. */
        SAFE_TO_RESEND,
        /** The sequence the tx was signed with is not known; look again later. */
        UNKNOWN
    }

    /** The result of a resend check. */
    public static final class Check {
        public final Status status;
        /** The tx hash checked (uppercase hex). */
        public final String txHash;
        /** The account's current sequence, or {@code null} when it was not read. */
        public final Long currentSequence;

        Check(Status status, String txHash, Long currentSequence) {
            this.status = status;
            this.txHash = txHash;
            this.currentSequence = currentSequence;
        }
    }

    /** A broadcast whose outcome is unknown. Never resend blindly: call {@code checkBeforeResend} first. */
    public static final class BroadcastUncertainException extends RuntimeException {
        private static final long serialVersionUID = 1L;
        public final String address;
        /** sha256 of the signed tx bytes, uppercase hex. */
        public final String txHash;
        /** The account sequence the tx was signed with, or {@code null}. */
        public final Long signedSequence;

        public BroadcastUncertainException(String address, String txHash, Long signedSequence, Throwable cause) {
            super("the broadcast of tx " + txHash + " has an unknown outcome (" + (cause == null ? "" : cause.getMessage())
                    + "); it may still be included. Check it before resending (checkBeforeResend)", cause);
            this.address = address;
            this.txHash = txHash;
            this.signedSequence = signedSequence;
        }
    }

    /** sha256 of signed tx bytes, uppercase hex (the chain's tx hash). */
    public static String txHashOf(byte[] txBytes) {
        try {
            return HexFormat.of().withUpperCase().formatHex(MessageDigest.getInstance("SHA-256").digest(txBytes));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Decide whether a tx may be resent, from whether it was found and the account's sequence now. */
    public static Check decide(String txHash, boolean found, Long currentSequence, Long signedSequence) {
        Status s;
        if (found) {
            s = Status.INCLUDED;
        } else if (signedSequence == null || currentSequence == null) {
            s = Status.UNKNOWN;
        } else if (Long.compareUnsigned(currentSequence, signedSequence) > 0) {
            s = Status.SEQUENCE_USED;
        } else {
            s = Status.SAFE_TO_RESEND;
        }
        return new Check(s, txHash == null ? "" : txHash.toUpperCase(), currentSequence);
    }
}
