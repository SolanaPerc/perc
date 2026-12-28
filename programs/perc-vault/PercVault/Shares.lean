/-!
# Shared vault: share accounting

A vault holds `v` coins behind `s` shares. A deposit mints shares and a withdrawal burns them, both rounded
against the person acting. Everything is a natural number of smallest coin units; no division appears in a
statement, so "value per share" is compared by cross-multiplication.

These are rules for a program that does not exist on Solana yet. They say nothing about the engine's pool,
trading losses or the withdrawal queue, which change `v` from outside.
-/
namespace PercVault

/-- Shares minted for depositing `a` coins into a vault worth `v` with `s` shares, rounded down. -/
def mint (a s v : Nat) : Nat := a * s / v

/-- Coins paid for burning `b` shares of a vault worth `v` with `s` shares, rounded down. -/
def payout (b s v : Nat) : Nat := b * v / s

/-- Minted shares are never worth more than the deposit. -/
theorem mint_rounds_down (a s v : Nat) : mint a s v * v ≤ a * s :=
  Nat.div_mul_le_self _ _

/-- A payout is never worth more than the shares burned. -/
theorem payout_rounds_down (b s v : Nat) : payout b s v * s ≤ b * v :=
  Nat.div_mul_le_self _ _

/-- A deposit never lowers the value behind each share: `v / s ≤ (v + a) / (s + minted)`. -/
theorem deposit_keeps_share_value (a s v : Nat) :
    v * (s + mint a s v) ≤ (v + a) * s := by
  have h := mint_rounds_down a s v
  have h2 : v * mint a s v = mint a s v * v := Nat.mul_comm _ _
  rw [Nat.mul_add, Nat.add_mul, h2]
  omega

/-- A payout never exceeds what the vault holds, when no more shares are burned than exist. -/
theorem payout_le_value (b s v : Nat) (hb : b ≤ s) : payout b s v ≤ v := by
  unfold payout
  apply Nat.div_le_of_le_mul
  exact Nat.mul_le_mul_right v hb

/-- A withdrawal never lowers the value behind each remaining share: `v / s ≤ (v - paid) / (s - b)`. -/
theorem withdrawal_keeps_share_value (b s v : Nat) (hb : b ≤ s) :
    v * (s - b) ≤ (v - payout b s v) * s := by
  have h := payout_rounds_down b s v
  have h2 : b * v = v * b := Nat.mul_comm _ _
  have hp := payout_le_value b s v hb
  have h3 : payout b s v * s ≤ v * s := Nat.mul_le_mul_right s hp
  have h4 : v * b ≤ v * s := Nat.mul_le_mul_left v hb
  rw [Nat.mul_sub, Nat.sub_mul]
  omega

/-- Depositing and at once withdrawing the minted shares never returns more than was deposited. -/
theorem round_trip_gains_nothing (a s v : Nat) :
    payout (mint a s v) (s + mint a s v) (v + a) ≤ a := by
  unfold payout
  apply Nat.div_le_of_le_mul
  have h := mint_rounds_down a s v
  have h2 : mint a s v * a = a * mint a s v := Nat.mul_comm _ _
  have h3 : (s + mint a s v) * a = a * s + a * mint a s v := by
    rw [Nat.add_mul, Nat.mul_comm s a, Nat.mul_comm (mint a s v) a]
  rw [Nat.mul_add, h3, h2]
  omega

/-- Two holders burning their shares together are paid at least as much as burning apart: splitting gains nothing. -/
theorem splitting_gains_nothing (b c s v : Nat) :
    payout b s v + payout c s v ≤ payout (b + c) s v := by
  unfold payout
  rcases Nat.eq_zero_or_pos s with h0 | hpos
  · subst h0; simp
  · rw [Nat.le_div_iff_mul_le hpos, Nat.add_mul (b * v / s), Nat.add_mul b]
    have h1 := Nat.div_mul_le_self (b * v) s
    have h2 := Nat.div_mul_le_self (c * v) s
    omega

end PercVault
