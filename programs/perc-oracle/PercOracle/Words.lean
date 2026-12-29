/-!
# Machine words

The two price programs (`programs/perc-metric/src/lib.rs`, `programs/perc-feed/src/lib.rs`) compute on `u64`
values read from eight little-endian bytes, with one product taken in `u128`. Here every quantity is a natural
number and each place where the Rust code truncates, saturates or panics is written out, so a theorem that a
value stays below `U64` is a statement that the Rust operation does not wrap.
-/
namespace PercOracle

/-- `2^64`: one more than the largest `u64`. -/
def U64 : Nat := 18446744073709551616
/-- `2^128`: one more than the largest `u128`. -/
def U128 : Nat := 340282366920938463463374607431768211456
/-- `MAX_PRICE` in both programs: the largest price the engine takes (USD, six decimals). -/
def MAX_PRICE : Nat := 1000000000000
/-- `MAX_MOVE_CAP_BPS` in `perc-metric`: no feed's step is larger than a quarter. -/
def MOVE_CAP : Nat := 2500

/-- `u64::saturating_add`. -/
def satAdd (a b : Nat) : Nat := if a + b < U64 then a + b else U64 - 1

theorem satAdd_lt (a b : Nat) : satAdd a b < U64 := by
  unfold satAdd; split <;> simp only [U64] at * <;> omega

/-- Without saturation the saturating sum is the sum. -/
theorem satAdd_eq (a b : Nat) (h : a + b < U64) : satAdd a b = a + b := by
  unfold satAdd; simp [h]

/-- A saturating sum never exceeds the true sum. -/
theorem satAdd_le (a b : Nat) : satAdd a b ≤ a + b := by
  unfold satAdd; split <;> simp only [U64] at * <;> omega

/-- The product of two `u64` values fits a `u128`, so `last as u128 * max_move_bps as u128` cannot wrap. -/
theorem mul_fits_u128 (a b : Nat) (ha : a < U64) (hb : b < U64) : a * b < U128 := by
  have h1 : a * b ≤ (U64 - 1) * (U64 - 1) := Nat.mul_le_mul (by omega) (by omega)
  have h2 : (U64 - 1) * (U64 - 1) < U128 := by decide
  omega

end PercOracle
