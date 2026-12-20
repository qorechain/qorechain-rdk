package io.github.qorechain.rdk.tx;

import java.math.BigInteger;
import java.util.List;

/** Default fees at the chain's minimum gas price (0.1 uqor per gas). */
public final class Fees {
    private Fees() {}

    /** The chain's minimum gas price. */
    public static final String MIN_GAS_PRICE = "0.1uqor";
    /**
     * The gas limit the kit uses when none is given and the fee cannot be simulated (a backend
     * without simulation, or a node that gives no estimate).
     */
    public static final long DEFAULT_GAS_LIMIT = 200_000;

    /**
     * The multiplier, in tenths, applied to a simulated gas estimate when a hybrid broadcast names
     * no fee: 1.4, as in the TypeScript kit's {@code "auto"} fee.
     */
    public static final long AUTO_GAS_MULTIPLIER_TENTHS = 14;

    /** The gas limit for a simulated estimate: ceil(estimate x 1.4). */
    public static long autoGasLimit(long simulated) {
        return (simulated * AUTO_GAS_MULTIPLIER_TENTHS + 9) / 10;
    }

    /** The least fee, in uqor, the chain accepts for {@code gas}: ceil(gas / 10). */
    public static BigInteger minimumFeeAmount(long gas) {
        BigInteger g = new BigInteger(Long.toUnsignedString(gas));
        BigInteger[] qr = g.divideAndRemainder(BigInteger.TEN);
        return qr[1].signum() == 0 ? qr[0] : qr[0].add(BigInteger.ONE);
    }

    /** A fee of {@code gas} at the minimum gas price. */
    public static Tx.Fee minimumFee(long gas) {
        return new Tx.Fee(List.of(new Tx.Coin("uqor", minimumFeeAmount(gas).toString())), gas);
    }

    /** {@code fee}, or the minimum for its gas limit (default 200000) when it carries no amount. */
    public static Tx.Fee orMinimum(Tx.Fee fee) {
        if (fee == null) {
            return minimumFee(DEFAULT_GAS_LIMIT);
        }
        long gas = fee.gasLimit == 0 ? DEFAULT_GAS_LIMIT : fee.gasLimit;
        if (fee.amount == null || fee.amount.isEmpty()) {
            return minimumFee(gas);
        }
        return gas == fee.gasLimit ? fee : new Tx.Fee(fee.amount, gas);
    }
}
