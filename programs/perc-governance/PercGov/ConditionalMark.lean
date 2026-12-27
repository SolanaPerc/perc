import PercGov.Promises

/-!
# The price of a conditional market comes from its own trades

A conditional market has no outside price: nothing else trades "this coin if the proposal passes". Lean Percolator's
Core takes a market's mark from the market's price key. For a conditional market that key is a rule, not a person:
the mark follows the market's own fills. A fill counts only from a minimum size on, and one fill moves the mark by one
step at most. Governance then reads that mark (`PercolatorPrice.lean`) and averages it over time (`Twap.lean`).

Proved here: how far fills can move the mark, and how much has to trade for it. NOT proved, and not true: that trading
costs money. Somebody who trades with himself pays the fees and nothing else. The size and the step set how much
volume a move needs; the market's fee sets what that volume costs.
-/
set_option autoImplicit false

namespace PercGov.ConditionalMark

structure MarkRule where
  /-- The most that one fill moves the mark. -/
  step : Nat
  /-- A smaller fill does not count. -/
  minSize : Nat
deriving DecidableEq, Repr

structure Fill where
  price : Nat
  size : Nat
deriving DecidableEq, Repr

/-- A fill counts when it is large enough and has a price. -/
def counts (r : MarkRule) (f : Fill) : Bool := decide (r.minSize ≤ f.size) && decide (0 < f.price)

/-- The mark after one fill. -/
def markAfter (r : MarkRule) (mark : Nat) (f : Fill) : Nat :=
  if counts r f then clamp mark f.price r.step else mark

/-- The mark after some fills, in their order. -/
def markAfterAll (r : MarkRule) (mark : Nat) : List Fill → Nat
  | [] => mark
  | f :: fs => markAfterAll r (markAfter r mark f) fs

/-- What traded in the fills that count. -/
def volume (r : MarkRule) : List Fill → Nat
  | [] => 0
  | f :: fs => (if counts r f then f.size else 0) + volume r fs

/-- M1. One fill moves the mark by one step at most, up or down. -/
theorem one_fill_one_step (r : MarkRule) (mark : Nat) (f : Fill) :
    markAfter r mark f ≤ mark + r.step ∧ mark ≤ markAfter r mark f + r.step := by
  unfold markAfter; split
  · exact ⟨clamp_le _ _ _, le_clamp _ _ _⟩
  · exact ⟨Nat.le_add_right _ _, Nat.le_add_right _ _⟩

/-- M2. A fill that is too small, or has no price, changes nothing. -/
theorem small_fill_ignored (r : MarkRule) (mark : Nat) (f : Fill) (small : f.size < r.minSize ∨ f.price = 0) :
    markAfter r mark f = mark := by
  have : counts r f = false := by
    unfold counts; rcases small with s | s
    · simp [Nat.not_le.mpr s]
    · simp [s]
  simp [markAfter, this]

/-- M3. The mark never falls to 0: a market that has a price keeps one. -/
theorem mark_stays_positive (r : MarkRule) (mark : Nat) (f : Fill) (pos : 0 < mark) : 0 < markAfter r mark f := by
  unfold markAfter; split
  · rename_i c
    have price : 0 < f.price := by simp [counts] at c; exact c.2
    unfold clamp; split
    · omega
    · split <;> omega
  · exact pos

private theorem cost_step (a k s v w : Nat) (ih : a * k ≤ s * v) (size : k ≤ w) : (a + s) * k ≤ s * (w + v) := by
  rw [Nat.add_mul, Nat.mul_add, Nat.add_comm (s * w)]
  exact Nat.add_le_add ih (Nat.mul_le_mul_left s size)

/-- M4. To move the mark up by `d`, at least `d * minSize / step` has to trade. And the same for down. -/
theorem moving_costs_volume (r : MarkRule) (mark : Nat) (fs : List Fill) :
    (markAfterAll r mark fs - mark) * r.minSize ≤ r.step * volume r fs ∧
    (mark - markAfterAll r mark fs) * r.minSize ≤ r.step * volume r fs := by
  induction fs generalizing mark with
  | nil => simp [markAfterAll, volume]
  | cons f fs ih =>
    have next := ih (markAfter r mark f)
    have one := one_fill_one_step r mark f
    by_cases c : counts r f = true
    · have size : r.minSize ≤ f.size := by simp [counts] at c; exact c.1
      simp only [markAfterAll, volume, c, ite_true]
      constructor
      · exact Nat.le_trans (Nat.mul_le_mul_right _ (by omega)) (cost_step _ _ _ _ _ next.1 size)
      · exact Nat.le_trans (Nat.mul_le_mul_right _ (by omega)) (cost_step _ _ _ _ _ next.2 size)
    · have same : markAfter r mark f = mark := by simp [markAfter, c]
      simp only [markAfterAll, volume, c, same]
      simpa using ih mark

/-- M5. Fills that are all too small move nothing, however many there are. -/
theorem dust_moves_nothing (r : MarkRule) (mark : Nat) (fs : List Fill) (dust : ∀ f ∈ fs, f.size < r.minSize) :
    markAfterAll r mark fs = mark := by
  induction fs generalizing mark with
  | nil => rfl
  | cons f fs ih =>
    simp only [markAfterAll]
    rw [small_fill_ignored r mark f (.inl (dust f (List.mem_cons_self ..)))]
    exact ih mark (fun g m => dust g (List.mem_cons_of_mem _ m))

end PercGov.ConditionalMark
