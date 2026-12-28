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

/-!
# Held to the close, and a thin pool needs more

Two more tests on top of `passesEarned`, both for the push that nobody trades against.

**Held to the close.** Trading stops at the end of the period, and the pass pool's own price at that moment (its
`mark`, from what it holds, not the stepped reading) has to stand above the opening price by the margin. A pusher who
sells back before the end leaves a close at or under the opening price and the proposal fails
(`sold_back_fails`). A pusher who does not sell back cannot do it later: the pool is closed, the proposal passes, the
pass side is the one that is paid, and he owns the coin at the price he pushed it to.

**A thin pool needs more.** A realm names a depth under which a pool counts as thin and an extra margin for it. The
margin a proposal is decided with is fixed when it is opened, from the money its pools were opened with
(`marginFor`). A larger margin only ever fails more (`margin_only_narrows`).

Still NOT given: a pusher who is right to keep the coin (he believes the price) pays nothing extra, and when nobody
at all sells into a pushed pool there is still nobody to take his money. The tests decide where a push has to stand
and for how long, not that somebody opposes it.
-/

/-- The pool's price at the close stands above the opening price by the margin. -/
def heldToClose (r : Rule) (opened close : Nat) : Bool :=
  decide (opened * (10000 + r.marginBps) < close * 10000)

/-- The whole decision of a proposal with pools. -/
def passesHeld (r : Rule) (opened close : Nat) (pass fail : Twap) : Bool :=
  passesEarned r opened pass fail && heldToClose r opened close

/-- H1. Sold back to the opening price or under it before the close: the proposal fails, whatever was read before. -/
theorem sold_back_fails (r : Rule) (opened close : Nat) (pass fail : Twap) (back : close ≤ opened) :
    passesHeld r opened close pass fail = false := by
  have a : close * 10000 ≤ opened * 10000 := Nat.mul_le_mul_right _ back
  have b : opened * 10000 ≤ opened * (10000 + r.marginBps) := Nat.mul_le_mul_left _ (Nat.le_add_right _ _)
  have : ¬ opened * (10000 + r.marginBps) < close * 10000 := Nat.not_lt.mpr (Nat.le_trans a b)
  simp [passesHeld, heldToClose, this]

/-- H2. The test only narrows. -/
theorem held_only_narrows (r : Rule) (opened close : Nat) (pass fail : Twap)
    (h : passesHeld r opened close pass fail = true) : passesEarned r opened pass fail = true ∧ opened < close := by
  simp only [passesHeld, heldToClose, Bool.and_eq_true, decide_eq_true_eq] at h
  refine ⟨h.1, ?_⟩
  have b : opened * 10000 ≤ opened * (10000 + r.marginBps) := Nat.mul_le_mul_left _ (Nat.le_add_right _ _)
  exact Nat.lt_of_mul_lt_mul_right (Nat.lt_of_le_of_lt b h.2)

/-- The margin a proposal is decided with: the realm's, plus `extra` when its pools were opened with less money than
`deep`. -/
def marginFor (margin extra deep money : Nat) : Nat := if money < deep then margin + extra else margin

theorem marginFor_ge (margin extra deep money : Nat) : margin ≤ marginFor margin extra deep money := by
  unfold marginFor; split <;> omega

theorem marginFor_thin (margin extra deep money : Nat) (thin : money < deep) :
    marginFor margin extra deep money = margin + extra := by simp [marginFor, thin]

/-- H3. A larger margin only fails more: what passes with the larger margin passes with the smaller one. -/
theorem margin_only_narrows (r s : Rule) (opened close : Nat) (pass fail : Twap)
    (same : r.minSlots = s.minSlots) (more : r.marginBps ≤ s.marginBps)
    (h : passesHeld s opened close pass fail = true) : passesHeld r opened close pass fail = true := by
  simp only [passesHeld, passesEarned, passes, readEnough, beats, earned, heldToClose, Bool.and_eq_true,
    decide_eq_true_eq] at h ⊢
  obtain ⟨⟨⟨h1, h2⟩, h3⟩, h4⟩ := h
  have k : 10000 + r.marginBps ≤ 10000 + s.marginBps := by omega
  refine ⟨⟨⟨by rw [same]; exact h1, ?_⟩, ?_⟩, ?_⟩
  · exact Nat.lt_of_le_of_lt (Nat.mul_le_mul_left _ k) h2
  · exact Nat.lt_of_le_of_lt (Nat.mul_le_mul_left _ k) h3
  · exact Nat.lt_of_le_of_lt (Nat.mul_le_mul_left _ k) h4

/-! ### In 64-bit words -/

@[inline] def held64 (r : Rule64) (opened close : UInt64) : Bool :=
  decide (opened * (10000 + r.marginBps) < close * 10000)

@[inline] def marginFor64 (margin extra deep money : UInt64) : UInt64 :=
  if money < deep then margin + extra else margin

/-- What op 29 writes: `decideEarned`, and the close. -/
@[inline] def M64.decideHeld (m : M64) (r : Rule64) (opened close : UInt64) : M64 :=
  let q := m.observe r m.endSlot m.passLast m.failLast
  { q with passed := if passes64 r q && earned64 r opened q && held64 r opened close then 1 else 3 }

/-- H4. The 64-bit close test is the rule, for prices of at most 2^24 and a margin of at most 100%. -/
theorem held64_spec (r : Rule64) (opened close : UInt64) (ok : r.Ok) (ho : opened.toNat ≤ CAP)
    (hc : close.toNat ≤ CAP) : held64 r opened close = heldToClose r.spec opened.toNat close.toNat := by
  have cap : CAP = 16777216 := rfl
  have mg := ok.1
  have k : (10000 + r.marginBps).toNat = 10000 + r.marginBps.toNat := by
    rw [add64 _ _ (by simp; omega)]; rfl
  have big := Nat.mul_le_mul ho (show 10000 + r.marginBps.toNat ≤ 20000 by omega)
  have lhs : (opened * (10000 + r.marginBps)).toNat = opened.toNat * (10000 + r.marginBps.toNat) := by
    rw [mul64 _ _ (by rw [k]; omega), k]
  have rhs : (close * 10000).toNat = close.toNat * 10000 := by
    rw [mul64 _ _ (by simp; omega)]; rfl
  have e : heldToClose r.spec opened.toNat close.toNat =
      decide (opened.toNat * (10000 + r.marginBps.toNat) < close.toNat * 10000) := rfl
  rw [e, Bool.eq_iff_iff]
  simp only [held64, decide_eq_true_eq, UInt64.lt_iff_toNat_lt, lhs, rhs]

/-- H5. The margin in words is `marginFor`, when the sum fits. -/
theorem marginFor64_spec (margin extra deep money : UInt64) (fits : margin.toNat + extra.toNat ≤ 10000) :
    (marginFor64 margin extra deep money).toNat = marginFor margin.toNat extra.toNat deep.toNat money.toNat := by
  unfold marginFor64 marginFor
  by_cases h : money < deep
  · have : money.toNat < deep.toNat := UInt64.lt_iff_toNat_lt.mp h
    have e : (margin + extra).toNat = margin.toNat + extra.toNat := add64 margin extra (by omega)
    simp [h, this, e]
  · have : ¬ money.toNat < deep.toNat := fun c => h (UInt64.lt_iff_toNat_lt.mpr c)
    simp [h, this]

/-- H6. Nothing passes op 29 without all three tests. -/
theorem decideHeld_passed (m : M64) (r : Rule64) (opened close : UInt64) (h : (m.decideHeld r opened close).passed = 1) :
    passes64 r (m.observe r m.endSlot m.passLast m.failLast) = true ∧
      earned64 r opened (m.observe r m.endSlot m.passLast m.failLast) = true ∧ held64 r opened close = true := by
  simp only [M64.decideHeld] at h
  split at h
  · rename_i c; simpa [Bool.and_eq_true, and_assoc] using c
  · cases h

/-!
# A falling market: the opening price follows a reference down

With the tests above, a proposal fails when the coin falls for everybody during the period, even if it is the
better of the two: the pass side ends under the opening price. Telling the two apart needs a price from outside the
pools. A realm may name one reference market. At every reading the program writes down the *rebased opening price*:
the opening price times (reference now / reference at opening), and never more than the opening price itself
(`rebase`). The proposal then has to stand above the average of those, and close above the last of them.

So the reference can only make passing easier, only when it fell, and only by as much as it fell
(`rebase_le`, `rebased_floor`). With no reference, or one that never fell, this is exactly the rule above
(`earnedBy_flat`). A push on the fail side alone still passes nothing (`under_bench_fails`).

What this adds to trust: whoever can move the reference market's price down can make proposals of that realm easier
to pass, down to nothing if the price goes to nothing. The reference is an oracle mark of a market the realm's
founder chose. That is a new assumption and it is the owner's choice (28 Dec 2026).
-/

/-- The opening price, moved by the reference: `opened * now / atOpen` rounded up, and never above `opened`. -/
def rebase (opened atOpen now : Nat) : Nat := min opened (opened * now / atOpen + 1)

theorem rebase_le (opened atOpen now : Nat) : rebase opened atOpen now ≤ opened := Nat.min_le_left _ _

/-- A reference that did not fall changes nothing. -/
theorem rebase_flat (opened atOpen now : Nat) (pos : 0 < atOpen) (up : atOpen ≤ now) :
    rebase opened atOpen now = opened := by
  have : opened ≤ opened * now / atOpen :=
    (Nat.le_div_iff_mul_le pos).mpr (Nat.mul_le_mul_left _ up)
  unfold rebase; omega

/-- The rebased price is never under the true ratio: rounding goes against the proposal. -/
theorem rebase_ge (opened atOpen now : Nat) (pos : 0 < atOpen) :
    opened * now ≤ rebase opened atOpen now * atOpen ∨ rebase opened atOpen now = opened := by
  unfold rebase
  by_cases h : opened ≤ opened * now / atOpen + 1
  · right; omega
  · left
    have e : min opened (opened * now / atOpen + 1) = opened * now / atOpen + 1 := by omega
    rw [e]
    have := Nat.lt_div_mul_add (a := opened * now) pos
    rw [Nat.add_mul]; omega

/-- The pass average stands above the average rebased opening price by the margin. `benchAcc` is the sum of the
rebased opening prices over the slots, the way `pass.acc` is the sum of the pass prices. -/
def earnedBy (r : Rule) (benchAcc : Nat) (pass : Twap) : Bool :=
  decide (benchAcc * (10000 + r.marginBps) < pass.acc * 10000)

/-- The whole decision with a reference. -/
def passesRebased (r : Rule) (benchAcc benchLast close : Nat) (pass fail : Twap) : Bool :=
  passes r pass fail && earnedBy r benchAcc pass && heldToClose r benchLast close

/-- R1. With no reference (every rebased price is the opening price) it is the rule without one. -/
theorem earnedBy_flat (r : Rule) (opened : Nat) (pass : Twap) :
    earnedBy r (opened * pass.slots) pass = earned r opened pass := rfl

/-- R2. A pass side that never stood above the rebased opening price on average fails, whatever the fail side
shows. -/
theorem under_bench_fails (r : Rule) (benchAcc benchLast close : Nat) (pass fail : Twap) (under : pass.acc ≤ benchAcc) :
    passesRebased r benchAcc benchLast close pass fail = false := by
  have a : pass.acc * 10000 ≤ benchAcc * 10000 := Nat.mul_le_mul_right _ under
  have b : benchAcc * 10000 ≤ benchAcc * (10000 + r.marginBps) := Nat.mul_le_mul_left _ (Nat.le_add_right _ _)
  have : ¬ benchAcc * (10000 + r.marginBps) < pass.acc * 10000 := Nat.not_lt.mpr (Nat.le_trans a b)
  simp [passesRebased, earnedBy, this]

/-- R3. The reference helps by no more than it fell: if the rebased price never went under `floor`, a passing
proposal stood above `floor` on average and at the close. -/
theorem rebased_floor (r : Rule) (benchAcc benchLast close floor : Nat) (pass fail : Twap)
    (accFloor : floor * pass.slots ≤ benchAcc) (lastFloor : floor ≤ benchLast)
    (h : passesRebased r benchAcc benchLast close pass fail = true) :
    floor * pass.slots < pass.acc ∧ floor < close := by
  simp only [passesRebased, earnedBy, heldToClose, Bool.and_eq_true, decide_eq_true_eq] at h
  obtain ⟨⟨-, h2⟩, h3⟩ := h
  have k : 10000 ≤ 10000 + r.marginBps := Nat.le_add_right _ _
  constructor
  · have : floor * pass.slots * 10000 ≤ benchAcc * (10000 + r.marginBps) := Nat.mul_le_mul accFloor k
    exact Nat.lt_of_mul_lt_mul_right (Nat.lt_of_le_of_lt this h2)
  · have : floor * 10000 ≤ benchLast * (10000 + r.marginBps) := Nat.mul_le_mul lastFloor k
    exact Nat.lt_of_mul_lt_mul_right (Nat.lt_of_le_of_lt this h3)

/-- R4. A reference never makes passing harder: with rebased prices at or under the opening price, what passed
without a reference passes with it. -/
theorem rebased_only_widens (r : Rule) (opened benchAcc benchLast close : Nat) (pass fail : Twap)
    (acc : benchAcc ≤ opened * pass.slots) (last : benchLast ≤ opened)
    (h : passesHeld r opened close pass fail = true) : passesRebased r benchAcc benchLast close pass fail = true := by
  simp only [passesHeld, passesEarned, earned, heldToClose, passesRebased, earnedBy, Bool.and_eq_true,
    decide_eq_true_eq] at h ⊢
  obtain ⟨⟨h1, h2⟩, h3⟩ := h
  exact ⟨⟨h1, Nat.lt_of_le_of_lt (Nat.mul_le_mul_right _ acc) h2⟩,
    Nat.lt_of_le_of_lt (Nat.mul_le_mul_right _ last) h3⟩

/-! ### In 64-bit words -/

@[inline] def earnedBy64 (r : Rule64) (benchAcc : UInt64) (m : M64) : Bool :=
  decide (benchAcc * (10000 + r.marginBps) < m.passAcc * 10000)

/-- What op 29 writes. The last stretch of the period is counted at the last prices, for the rebased opening price
as for the two pools. -/
@[inline] def M64.decideRebased (m : M64) (r : Rule64) (benchLast benchAcc close : UInt64) : M64 :=
  let q := m.observe r m.endSlot m.passLast m.failLast
  let acc := benchAcc + benchLast * (q.slots - m.slots)
  { q with passed := if passes64 r q && earnedBy64 r acc q && held64 r benchLast close then 1 else 3 }

/-- R5. The 64-bit test is the rule when the sums fit: a margin of at most 100% and sums of at most 2^48. -/
theorem earnedBy64_spec (m : M64) (r : Rule64) (benchAcc : UInt64) (pass : Twap) (ok : r.Ok)
    (ha : m.passAcc.toNat = pass.acc) (b : pass.acc ≤ CAP * CAP) (bb : benchAcc.toNat ≤ CAP * CAP) :
    earnedBy64 r benchAcc m = earnedBy r.spec benchAcc.toNat pass := by
  have sq : CAP * CAP = 281474976710656 := by decide
  have mg := ok.1
  have k : (10000 + r.marginBps).toNat = 10000 + r.marginBps.toNat := by
    rw [add64 _ _ (by simp; omega)]; rfl
  have big := Nat.mul_le_mul (sq ▸ bb) (show 10000 + r.marginBps.toNat ≤ 20000 by omega)
  have lhs : (benchAcc * (10000 + r.marginBps)).toNat = benchAcc.toNat * (10000 + r.marginBps.toNat) := by
    rw [mul64 _ _ (by rw [k]; omega), k]
  have rhs : (m.passAcc * 10000).toNat = pass.acc * 10000 := by
    rw [mul64 _ _ (by rw [ha]; simp; omega), ha]; rfl
  have e : earnedBy r.spec benchAcc.toNat pass =
      decide (benchAcc.toNat * (10000 + r.marginBps.toNat) < pass.acc * 10000) := rfl
  rw [e, Bool.eq_iff_iff]
  simp only [earnedBy64, decide_eq_true_eq, UInt64.lt_iff_toNat_lt, lhs, rhs]

/-- R6. Nothing passes op 29 without all three tests. -/
theorem decideRebased_passed (m : M64) (r : Rule64) (benchLast benchAcc close : UInt64)
    (h : (m.decideRebased r benchLast benchAcc close).passed = 1) :
    passes64 r (m.observe r m.endSlot m.passLast m.failLast) = true ∧
      earnedBy64 r (benchAcc + benchLast * ((m.observe r m.endSlot m.passLast m.failLast).slots - m.slots))
        (m.observe r m.endSlot m.passLast m.failLast) = true ∧ held64 r benchLast close = true := by
  simp only [M64.decideRebased] at h
  split at h
  · rename_i c; simpa [Bool.and_eq_true, and_assoc] using c
  · cases h

/-!
# A pass has a price

What is still open after the tests above: a buyer who lifts the pass price, holds it to the close and keeps the coin
passes the proposal if nobody sells into him. If he also owns the pools, what he paid went to himself. No rule about
prices can make somebody oppose him.

So passing gets a price that does not depend on anybody else. Every buy pays a fee (`fee`, rounded up), and the fee
is taken out of the trade for good: it is not in the pool, not the pool owner's, not the realm's. A proposal passes
only if the fees taken on its pass side add up to at least the realm's `minBurn` (`paid`). The pass side is the side
that is paid when the proposal passes, so those fees are really gone; on the side that does not happen every trade
is void and its fees come back with it.

Proved: without that much taken, nothing passes (`unpaid_fails`); the test only narrows (`paid_only_narrows`); a fee
is at least its share of the trade and never more than the trade (`fee_covers`, `fee_le`); with no fee and no
minimum it is the rule above (`fee_zero`, `paid_free`).

What it does NOT do: it does not stop somebody who is willing to pay `minBurn` and to own the coin at the price he
pushed it to. It makes the cheapest unopposed pass cost `minBurn`, to whoever sends it and through however many
wallets, and that is all it does. The number is the realm's.
-/

/-- The fee of a buy of `x`, at `bps` hundredths of a percent, rounded up: against the buyer. -/
def fee (x bps : Nat) : Nat := x - x * (10000 - bps) / 10000

/-- F1. A fee is never more than the trade. -/
theorem fee_le (x bps : Nat) : fee x bps ≤ x := Nat.sub_le _ _

/-- F2. A fee is at least its share of the trade. -/
theorem fee_covers (x bps : Nat) (h : bps ≤ 10000) : x * bps ≤ fee x bps * 10000 := by
  unfold fee
  have q := Nat.div_mul_le_self (x * (10000 - bps)) 10000
  have e : x * (10000 - bps) = x * 10000 - x * bps := Nat.mul_sub _ _ _
  have le : x * bps ≤ x * 10000 := Nat.mul_le_mul_left _ h
  rw [Nat.sub_mul]
  omega

/-- F3. No fee rate, no fee. -/
theorem fee_zero (x : Nat) : fee x 0 = 0 := by
  unfold fee
  rw [Nat.sub_zero, Nat.mul_div_cancel _ (by decide : 0 < 10000)]
  exact Nat.sub_self _

/-- The fees taken on the pass side reach the realm's minimum. -/
def paid (minBurn burned : Nat) : Bool := decide (minBurn ≤ burned)

/-- The whole decision: the three tests on prices, and the price of a pass. -/
def passesPaid (r : Rule) (benchAcc benchLast close minBurn burned : Nat) (pass fail : Twap) : Bool :=
  passesRebased r benchAcc benchLast close pass fail && paid minBurn burned

/-- F4. Less taken than the minimum: the proposal fails, whatever the prices say. -/
theorem unpaid_fails (r : Rule) (benchAcc benchLast close minBurn burned : Nat) (pass fail : Twap)
    (short : burned < minBurn) : passesPaid r benchAcc benchLast close minBurn burned pass fail = false := by
  have : ¬ minBurn ≤ burned := Nat.not_le.mpr short
  simp [passesPaid, paid, this]

/-- F5. The test only narrows, and a pass means the minimum was taken. -/
theorem paid_only_narrows (r : Rule) (benchAcc benchLast close minBurn burned : Nat) (pass fail : Twap)
    (h : passesPaid r benchAcc benchLast close minBurn burned pass fail = true) :
    passesRebased r benchAcc benchLast close pass fail = true ∧ minBurn ≤ burned := by
  simpa [passesPaid, paid] using h

/-- F6. With no minimum it is the rule without one. -/
theorem paid_free (r : Rule) (benchAcc benchLast close burned : Nat) (pass fail : Twap) :
    passesPaid r benchAcc benchLast close 0 burned pass fail = passesRebased r benchAcc benchLast close pass fail := by
  simp [passesPaid, paid]

/-! ### In 64-bit words -/

@[inline] def paid64 (minBurn burned : UInt64) : Bool := decide (minBurn ≤ burned)

/-- F7. The 64-bit test is the rule. -/
theorem paid64_spec (minBurn burned : UInt64) : paid64 minBurn burned = paid minBurn.toNat burned.toNat := by
  rw [Bool.eq_iff_iff]
  simp only [paid64, paid, decide_eq_true_eq, UInt64.le_iff_toNat_le]

/-- What op 29 writes. -/
@[inline] def M64.decidePaid (m : M64) (r : Rule64) (benchLast benchAcc close minBurn burned : UInt64) : M64 :=
  let q := m.observe r m.endSlot m.passLast m.failLast
  let acc := benchAcc + benchLast * (q.slots - m.slots)
  { q with passed :=
      if passes64 r q && earnedBy64 r acc q && held64 r benchLast close && paid64 minBurn burned then 1 else 3 }

/-- F8. Nothing passes op 29 without all four tests. -/
theorem decidePaid_passed (m : M64) (r : Rule64) (benchLast benchAcc close minBurn burned : UInt64)
    (h : (m.decidePaid r benchLast benchAcc close minBurn burned).passed = 1) :
    passes64 r (m.observe r m.endSlot m.passLast m.failLast) = true ∧
      earnedBy64 r (benchAcc + benchLast * ((m.observe r m.endSlot m.passLast m.failLast).slots - m.slots))
        (m.observe r m.endSlot m.passLast m.failLast) = true ∧ held64 r benchLast close = true ∧
      paid64 minBurn burned = true := by
  simp only [M64.decidePaid] at h
  split at h
  · rename_i c; simpa [Bool.and_eq_true, and_assoc] using c
  · cases h

end PercGov
