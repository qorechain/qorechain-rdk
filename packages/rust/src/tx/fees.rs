//! Default fees at the chain's minimum gas price (0.1 uqor per gas).

/// The chain's minimum gas price.
pub const MIN_GAS_PRICE: &str = "0.1uqor";
/// The gas limit the kit uses when none is given and the fee cannot be
/// simulated (a node that gives no estimate). [`super::TxOptions::default`]
/// carries it, and a hybrid broadcast with those default options asks the node
/// instead ([`auto_gas_limit`]).
pub const DEFAULT_GAS_LIMIT: u64 = 200_000;

/// The multiplier, in tenths, applied to a simulated gas estimate when a
/// broadcast names no fee: 1.4, as in the TypeScript kit's `"auto"` fee.
pub const AUTO_GAS_MULTIPLIER_TENTHS: u64 = 14;

/// The gas limit for a simulated estimate: ceil(estimate x 1.4).
pub fn auto_gas_limit(simulated: u64) -> u64 {
    (simulated * AUTO_GAS_MULTIPLIER_TENTHS).div_ceil(10)
}

/// The least fee, in uqor, the chain accepts for `gas`: ceil(gas / 10).
pub fn minimum_fee_amount(gas: u64) -> u128 {
    u128::from(gas).div_ceil(10)
}
