import PercGov.ConnectedMachine

/-!
# The pair in 64-bit words

What the Solana program computes when money goes into a pair, comes out of it, moves on one side, and when a fill
moves a side's mark. Each function refuses instead of wrapping, and each is proved to be the arithmetic of
`Conditional.lean` and `ConditionalMark.lean` on the numbers it touches.

What is NOT here: that the program's records, taken together, are a `Conditional.Pair` (a list of accounts). The
program keeps one record per account; these theorems are about the words of one step.
-/
set_option autoImplicit false

namespace PercGov
open ConditionalMark

/-- The mark of one side after a fill of `size` at `price`. A fill counts from `minSize` on and with a price above 0;
then the mark moves toward the price by `step` at most. -/
@[inline] def mark64 (mark price size step minSize : UInt64) : UInt64 :=
  if minSize ≤ size && 0 < price then clamp64 mark price step else mark

/-- P1. The mark in words is the mark of the rules. -/
theorem mark64_spec (mark price size step minSize : UInt64) (hm : mark.toNat ≤ CAP) (hp : price.toNat ≤ CAP)
    (hs : step.toNat ≤ CAP) :
    (mark64 mark price size step minSize).toNat =
      markAfter { step := step.toNat, minSize := minSize.toNat } mark.toNat { price := price.toNat, size := size.toNat } := by
  have a : (minSize ≤ size) ↔ minSize.toNat ≤ size.toNat := UInt64.le_iff_toNat_le
  have b : (0 < price) ↔ 0 < price.toNat := UInt64.lt_iff_toNat_lt
  unfold mark64 markAfter counts
  by_cases c : minSize ≤ size <;> by_cases d : 0 < price
  · simp [c, d, a.mp c, b.mp d, clamp64_spec mark price step hm hp hs]
  · simp [c, d, a.mp c, mt b.mpr d]
  · simp [c, d, mt a.mpr c]
  · simp [c, d, mt a.mpr c]

/-- P2. A mark that is at most `CAP` stays at most `CAP`, whatever fills come, as long as their prices are. So a
mark that this program wrote is never cut by the reading. -/
theorem mark64_le_cap (mark price size step minSize : UInt64) (hm : mark.toNat ≤ CAP) (hp : price.toNat ≤ CAP)
    (hs : step.toNat ≤ CAP) : (mark64 mark price size step minSize).toNat ≤ CAP := by
  rw [mark64_spec mark price size step minSize hm hp hs]
  unfold markAfter; split
  · unfold clamp; dsimp only; split
    · omega
    · split <;> omega
  · exact hm

/-- P3. A mark above 0 stays above 0. -/
theorem mark64_pos (mark price size step minSize : UInt64) (hm : mark.toNat ≤ CAP) (hp : price.toNat ≤ CAP)
    (hs : step.toNat ≤ CAP) (pos : 0 < mark.toNat) : 0 < (mark64 mark price size step minSize).toNat := by
  rw [mark64_spec mark price size step minSize hm hp hs]
  exact mark_stays_positive _ _ _ pos

/-- The check of money in: the three sums fit. The program requires this, then writes the three sums. -/
@[inline] def splitFits (vault pass fail x : UInt64) : Bool :=
  vault + x ≥ vault && pass + x ≥ pass && fail + x ≥ fail

/-- The check of money out: the vault and both sides of the account hold `x`. -/
@[inline] def mergeHas (vault pass fail x : UInt64) : Bool := x ≤ vault && x ≤ pass && x ≤ fail

/-- The check of a settled trade: the payer holds `x` and the receiver's claim fits. -/
@[inline] def moveHas (payer receiver x : UInt64) : Bool := x ≤ payer && receiver + x ≥ receiver

/-- Money in: `x` more in the vault and on each side of one account. `none`: a sum would not fit. -/
@[inline] def split64 (vault pass fail x : UInt64) : Option (UInt64 × UInt64 × UInt64) :=
  if splitFits vault pass fail x then some (vault + x, pass + x, fail + x) else none

/-- Money out while the proposal is open: `x` less in the vault and on each side. `none`: the account or the vault
does not hold `x`. -/
@[inline] def merge64 (vault pass fail x : UInt64) : Option (UInt64 × UInt64 × UInt64) :=
  if mergeHas vault pass fail x then some (vault - x, pass - x, fail - x) else none

/-- A settled trade on one side: `x` from one account to another. `none`: the payer does not hold `x`, or the
receiver's claim would not fit. -/
@[inline] def move64 (payer receiver x : UInt64) : Option (UInt64 × UInt64) :=
  if moveHas payer receiver x then some (payer - x, receiver + x) else none

/-- What an account is paid after the decision: its claim on the side that happened. -/
@[inline] def payout64 (outcome : UInt8) (pass fail : UInt64) : UInt64 := if outcome = 1 then pass else fail

/-- The outcome a pair takes from a decided proposal. A proposal that passed and was vetoed later (`2`) was still
decided "passed" by its two markets, so the pass side is paid. `0`: not decided, nothing is settled. -/
@[inline] def outcome64 (passed : UInt8) : UInt8 :=
  if passed = 1 || passed = 2 then 1 else if passed = 3 then 3 else 0

private theorem fits (a x : UInt64) (h : a + x ≥ a) : (a + x).toNat = a.toNat + x.toNat := by
  have h' : a.toNat ≤ (a + x).toNat := UInt64.le_iff_toNat_le.mp h
  rw [UInt64.toNat_add] at h' ⊢
  have ha := a.toNat_lt; have hx := x.toNat_lt
  by_cases c : a.toNat + x.toNat < 2 ^ 64
  · exact Nat.mod_eq_of_lt c
  · have : (a.toNat + x.toNat) % 2 ^ 64 = a.toNat + x.toNat - 2 ^ 64 := by
      rw [Nat.mod_eq_sub_mod (by omega)]; exact Nat.mod_eq_of_lt (by omega)
    omega

/-- P4. Money in adds exactly `x` three times; nothing wraps. This is `Conditional.Step.split` on the vault and on
the two claims of the account. -/
theorem split64_spec (vault pass fail x v p f : UInt64) (h : split64 vault pass fail x = some (v, p, f)) :
    v.toNat = vault.toNat + x.toNat ∧ p.toNat = pass.toNat + x.toNat ∧ f.toNat = fail.toNat + x.toNat := by
  unfold split64 splitFits at h
  split at h
  · rename_i c
    simp only [Bool.and_eq_true, decide_eq_true_eq] at c
    obtain ⟨⟨a, b⟩, d⟩ := c
    injection h with h; injection h with h1 h; injection h with h2 h3
    subst h1 h2 h3
    exact ⟨fits _ _ a, fits _ _ b, fits _ _ d⟩
  · cases h

/-- P5. Money out takes exactly `x` three times and is refused unless the account holds `x` on both sides. This is
`Conditional.Step.merge`. -/
theorem merge64_spec (vault pass fail x v p f : UInt64) (h : merge64 vault pass fail x = some (v, p, f)) :
    x.toNat ≤ pass.toNat ∧ x.toNat ≤ fail.toNat ∧
    v.toNat + x.toNat = vault.toNat ∧ p.toNat + x.toNat = pass.toNat ∧ f.toNat + x.toNat = fail.toNat := by
  unfold merge64 mergeHas at h
  split at h
  · rename_i c
    simp only [Bool.and_eq_true, decide_eq_true_eq] at c
    obtain ⟨⟨a, b⟩, d⟩ := c
    have a' := UInt64.le_iff_toNat_le.mp a
    have b' := UInt64.le_iff_toNat_le.mp b
    have d' := UInt64.le_iff_toNat_le.mp d
    injection h with h; injection h with h1 h; injection h with h2 h3
    subst h1 h2 h3
    rw [sub64 _ _ a', sub64 _ _ b', sub64 _ _ d']
    omega
  · cases h

/-- P6. A trade on one side is zero-sum on that side: what the payer loses the receiver gets, exactly. This is
`Conditional.Step.move`. -/
theorem move64_spec (payer receiver x a b : UInt64) (h : move64 payer receiver x = some (a, b)) :
    x.toNat ≤ payer.toNat ∧ a.toNat + b.toNat = payer.toNat + receiver.toNat := by
  unfold move64 moveHas at h
  split at h
  · rename_i c
    simp only [Bool.and_eq_true, decide_eq_true_eq] at c
    obtain ⟨c1, c2⟩ := c
    have c1' := UInt64.le_iff_toNat_le.mp c1
    injection h with h; injection h with h1 h2
    subst h1 h2
    rw [sub64 _ _ c1', fits _ _ c2]
    omega
  · cases h

/-- P7. The outcome of a pair is the outcome of the rules: `PASSED` or `FAILED`, and nothing while the proposal is
open. -/
theorem outcome64_spec (passed : UInt8) :
    (passed = 0 → outcome64 passed = 0) ∧ (passed = 1 → (outcome64 passed).toNat = PASSED) ∧
    (passed = 3 → (outcome64 passed).toNat = FAILED) := by
  refine ⟨?_, ?_, ?_⟩ <;> intro h <;> subst h <;> decide

/-- P8. The payout in words is `Conditional.Pair.payout`'s choice of side. -/
theorem payout64_spec (outcome : UInt8) (pass fail : UInt64) :
    (payout64 outcome pass fail).toNat = if outcome.toNat = PASSED then pass.toNat else fail.toNat := by
  unfold payout64 PASSED
  by_cases h : outcome = 1
  · subst h; simp
  · have : ¬ outcome.toNat = 1 := fun e => h (UInt8.toNat_inj.mp e)
    simp [h, this]

end PercGov
