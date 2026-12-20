package rdk

import "strconv"

// Both networks refuse a transaction whose fee is below 0.1 uqor per unit of
// gas (code 13, "insufficient fee", before inclusion: nothing is charged). A
// default fee here is never below that floor.

// MinGasPrice is the minimum gas price both networks accept.
const MinGasPrice = "0.1uqor"

// DefaultGasLimit is the gas limit used when a call names none and the fee
// cannot be simulated (an offline backend, or a node that gives no estimate).
const DefaultGasLimit uint64 = 200000

// AutoGasMultiplierTenths is the multiplier, in tenths, applied to a simulated
// gas estimate when a hybrid broadcast names no fee: 1.4, as in the
// TypeScript kit's "auto" fee.
const AutoGasMultiplierTenths uint64 = 14

// AutoGasLimit is the gas limit for a simulated estimate: ceil(estimate x 1.4).
func AutoGasLimit(simulated uint64) uint64 {
	return (simulated*AutoGasMultiplierTenths + 9) / 10
}

// MinimumFeeAmount is the smallest fee in uqor the networks accept for
// gasLimit: ceil(gasLimit x 0.1).
func MinimumFeeAmount(gasLimit uint64) uint64 {
	return gasLimit/10 + boolToUint(gasLimit%10 != 0)
}

func boolToUint(b bool) uint64 {
	if b {
		return 1
	}
	return 0
}

// DefaultFee is a fee for gasLimit (DefaultGasLimit when 0) at the minimum
// gas price.
func DefaultFee(gasLimit uint64) Fee {
	if gasLimit == 0 {
		gasLimit = DefaultGasLimit
	}
	return Fee{Amount: []Coin{{Denom: "uqor", Amount: strconv.FormatUint(MinimumFeeAmount(gasLimit), 10)}}, GasLimit: gasLimit}
}
