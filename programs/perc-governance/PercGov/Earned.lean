import PercGov.Machine

/-!
# A proposal has to be earned on its own side

`docs/perc-governance-pools.md` names the hole: trades on the side that does not happen are void, so somebody who
pushes the FAIL price down, makes the proposal pass, and is then handed everything back, has decided a vote for
nothing. `runner/tests/pools.rs` ran exactly that.

The rule here closes it. Beating the fail side is no longer enough. The pass side's own average has to stand above
the price both pools were opened at, by the same margin. The pass side is the side that is PAID when the proposal
passes: whatever was bought there to lift its price was really bought and stays bought. So the only way left to make
a proposal pass is to pay, on the side where the payment is final and where anybody who sold into the push keeps the
pusher's money.

Proved: a proposal whose pass side was never read above the opening price fails, whatever the fail side did
(`fail_side_alone_passes_nothing`, `unpushed_pass_side_fails`); the rule only ever turns a "passed" into a "failed"
(`earned_only_narrows`); and the 64-bit form is the rule (`earned64_spec`).

What this costs: when the coin falls for everybody during the period, a proposal that is better than its alternative
but still below the opening price fails. The rule fails closed.

What it does NOT do: it does not stop a push on the pass side that nobody trades against. Such a pusher still decides
the vote, and can sell back after the last reading. The rule only makes sure that the push is on the side where
trading against it pays.
-/
set_option autoImplicit false

namespace PercGov

/-- average(pass) * 10000 > opened * (10000 + margin), without division. -/
def earned (r : Rule) (opened : Nat) (pass : Twap) : Bool :=
  decide (opened * pass.slots * (10000 + r.marginBps) < pass.acc * 10000)

/-- The decision of a proposal whose prices come from pools: it beats the fail side AND it is earned. -/
def passesEarned (r : Rule) (opened : Nat) (pass fail : Twap) : Bool := passes r pass fail && earned r opened pass

/-- E1. The rule only narrows: what passes under it passed before. -/
theorem earned_only_narrows (r : Rule) (opened : Nat) (pass fail : Twap) (h : passesEarned r opened pass fail = true) :
    passes r pass fail = true := by
  simp only [passesEarned, Bool.and_eq_true] at h; exact h.1

/-- E2. A pass side that was never read above the opening price fails, WHATEVER the fail side says: pushing the fail
price down, to any depth and for any length of time, passes nothing. -/
theorem fail_side_alone_passes_nothing (r : Rule) (opened : Nat) (pass fail : Twap) (flat : Bounded pass opened) :
    passesEarned r opened pass fail = false := by
  have a : pass.acc * 10000 ≤ opened * pass.slots * 10000 := Nat.mul_le_mul_right _ flat.2
  have b : opened * pass.slots * 10000 ≤ opened * pass.slots * (10000 + r.marginBps) :=
    Nat.mul_le_mul_left _ (Nat.le_add_right _ _)
  have : ¬ opened * pass.slots * (10000 + r.marginBps) < pass.acc * 10000 := Nat.not_lt.mpr (Nat.le_trans a b)
  simp [passesEarned, earned, this]

/-- A reading that starts at the opening price and then takes these observations `(slot, price)`, in their order. -/
def readAll (step : Nat) (t : Twap) : List (Nat × Nat) → Twap
  | [] => t
  | (now, obs) :: rest => readAll step (t.observe now obs step) rest

theorem readAll_bounded (step cap : Nat) (t : Twap) (obs : List (Nat × Nat)) (h : Bounded t cap)
    (low : ∀ o ∈ obs, o.2 ≤ cap) : Bounded (readAll step t obs) cap := by
  induction obs generalizing t with
  | nil => exact h
  | cons o rest ih =>
    obtain ⟨now, price⟩ := o
    exact ih _ (observe_bounded t now price step cap h (low (now, price) (List.mem_cons_self ..)))
      (fun x m => low x (List.mem_cons_of_mem _ m))

/-- E3. The same, from the first reading on: if the pass pool never showed more than the opening price, the proposal
fails, for every history of the fail pool. -/
theorem unpushed_pass_side_fails (r : Rule) (opened start : Nat) (passObs : List (Nat × Nat)) (fail : Twap)
    (low : ∀ o ∈ passObs, o.2 ≤ opened) :
    passesEarned r opened (readAll r.step (Twap.start opened start) passObs) fail = false :=
  fail_side_alone_passes_nothing r opened _ fail
    (readAll_bounded r.step opened _ passObs (start_bounded opened start opened (Nat.le_refl _)) low)

/-- E4. What "earned" means: the pass side's average stood strictly above the opening price. -/
theorem earned_means (r : Rule) (opened : Nat) (pass : Twap) (h : earned r opened pass = true) :
    opened * pass.slots < pass.acc := by
  simp only [earned, decide_eq_true_eq] at h
  have b : opened * pass.slots * 10000 ≤ opened * pass.slots * (10000 + r.marginBps) :=
    Nat.mul_le_mul_left _ (Nat.le_add_right _ _)
  exact Nat.lt_of_mul_lt_mul_right (Nat.lt_of_le_of_lt b h)

/-! ### In 64-bit words -/

@[inline] def earned64 (r : Rule64) (opened : UInt64) (m : M64) : Bool :=
  decide (opened * m.slots * (10000 + r.marginBps) < m.passAcc * 10000)

/-- The decision the program writes for a proposal with pools: the last stretch of time is counted at the last
prices, as in `M64.finalize`, and the proposal passes only if it beats the fail side and is earned. -/
@[inline] def M64.decideEarned (m : M64) (r : Rule64) (opened : UInt64) : M64 :=
  let q := m.observe r m.endSlot m.passLast m.failLast
  { q with passed := if passes64 r q && earned64 r opened q then 1 else 3 }

/-- E5. The 64-bit test is the rule, in the range the program keeps: an opening price and a period of at most 2^24,
a margin of at most 100%, and a sum of prices that fits. Nothing wraps. -/
theorem earned64_spec (m : M64) (r : Rule64) (opened : UInt64) (pass : Twap) (ok : r.Ok)
    (ho : opened.toNat ≤ CAP) (hs : m.slots.toNat = pass.slots) (ha : m.passAcc.toNat = pass.acc)
    (sl : pass.slots ≤ CAP) (b : pass.acc ≤ CAP * CAP) :
    earned64 r opened m = earned r.spec opened.toNat pass := by
  have sq : CAP * CAP = 281474976710656 := by decide
  have mg := ok.1
  have os : opened.toNat * m.slots.toNat ≤ 281474976710656 := sq ▸ Nat.mul_le_mul ho (hs ▸ sl)
  have k : (10000 + r.marginBps).toNat = 10000 + r.marginBps.toNat := by
    rw [add64 _ _ (by simp; omega)]; rfl
  have e1 : (opened * m.slots).toNat = opened.toNat * m.slots.toNat := mul64 _ _ (by omega)
  have big := Nat.mul_le_mul os (show 10000 + r.marginBps.toNat ≤ 20000 by omega)
  have lhs : (opened * m.slots * (10000 + r.marginBps)).toNat =
      opened.toNat * m.slots.toNat * (10000 + r.marginBps.toNat) := by
    rw [mul64 _ _ (by rw [e1, k]; omega), e1, k]
  have rhs : (m.passAcc * 10000).toNat = pass.acc * 10000 := by
    rw [mul64 _ _ (by rw [ha]; simp; omega), ha]; rfl
  have e : earned r.spec opened.toNat pass =
      decide (opened.toNat * pass.slots * (10000 + r.marginBps.toNat) < pass.acc * 10000) := rfl
  rw [e, Bool.eq_iff_iff]
  simp only [earned64, decide_eq_true_eq, UInt64.lt_iff_toNat_lt, lhs, rhs, hs]

/-- E6. The program's decision never passes what the old decision failed, and nothing passes that is not earned. -/
theorem decideEarned_passed (m : M64) (r : Rule64) (opened : UInt64) (h : (m.decideEarned r opened).passed = 1) :
    passes64 r (m.observe r m.endSlot m.passLast m.failLast) = true ∧
      earned64 r opened (m.observe r m.endSlot m.passLast m.failLast) = true := by
  simp only [M64.decideEarned] at h
  split at h
  · rename_i c; simpa [Bool.and_eq_true] using c
  · cases h

end PercGov
