/**
 * Transaction fees at the network's minimum gas price.
 *
 * Both networks refuse a transaction whose fee is below 0.1 uqor per unit of
 * gas (code 13, "insufficient fee", before inclusion: nothing is charged). A
 * default fee here is never below that floor.
 */
import type { StdFee } from "@cosmjs/stargate";

/** The minimum gas price both networks accept, as a cosmjs gas price string. */
export const MIN_GAS_PRICE = "0.1uqor";
/** The minimum gas price as a fraction: uqor per gas = 1 / 10. */
export const MIN_GAS_PRICE_NUMERATOR = 1n;
export const MIN_GAS_PRICE_DENOMINATOR = 10n;
/** The gas limit used when a call names none. */
export const DEFAULT_GAS_LIMIT = 200_000;

/** The smallest fee in uqor the networks accept for `gasLimit`: ceil(gasLimit x 0.1). */
export function minimumFeeAmount(gasLimit: number | bigint): bigint {
  const gas = BigInt(gasLimit);
  if (gas < 0n) throw new RangeError(`gas limit ${gas} is negative`);
  return (gas * MIN_GAS_PRICE_NUMERATOR + MIN_GAS_PRICE_DENOMINATOR - 1n) / MIN_GAS_PRICE_DENOMINATOR;
}

/** An `StdFee` for `gasLimit` at the minimum gas price. */
export function minimumFee(gasLimit: number | bigint = DEFAULT_GAS_LIMIT): StdFee {
  return { amount: [{ denom: "uqor", amount: minimumFeeAmount(gasLimit).toString() }], gas: BigInt(gasLimit).toString() };
}

/** Whether `fee` pays at least the minimum gas price for its own gas limit. */
export function feeMeetsMinimum(fee: StdFee): boolean {
  const paid = fee.amount.filter((c) => c.denom === "uqor").reduce((n, c) => n + BigInt(c.amount), 0n);
  return paid >= minimumFeeAmount(BigInt(fee.gas));
}
