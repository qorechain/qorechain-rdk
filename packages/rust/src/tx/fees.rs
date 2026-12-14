//! Default fees at the chain's minimum gas price (0.1 uqor per gas).

/// The chain's minimum gas price.
pub const MIN_GAS_PRICE: &str = "0.1uqor";
/// The gas limit the kit uses when none is given.
pub const DEFAULT_GAS_LIMIT: u64 = 200_000;

/// The least fee, in uqor, the chain accepts for `gas`: ceil(gas / 10).
pub fn minimum_fee_amount(gas: u64) -> u128 {
    u128::from(gas).div_ceil(10)
}
