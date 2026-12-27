import PercGov.Proposal

/-!
# What this governance promises

Each `theorem` below is a promise with its proof. Lean checks the proofs. A human has to read only the sentences.
-/
set_option autoImplicit false

namespace PercGov

/-! ### One price cannot move the reading far -/

/-- 1. A counted price is never more than `step` above the last counted price. -/
theorem clamp_le (last obs step : Nat) : clamp last obs step ≤ last + step := by
  unfold clamp; split
  · omega
  · split <;> omega

/-- 2. A counted price is never more than `step` below the last counted price. -/
theorem le_clamp (last obs step : Nat) : last ≤ clamp last obs step + step := by
  unfold clamp; split
  · omega
  · split <;> omega

/-- 3. A price that is within `step` of the last counted price is counted as it is. -/
theorem clamp_exact (last obs step : Nat) (up : obs ≤ last + step) (down : last ≤ obs + step) :
    clamp last obs step = obs := by
  unfold clamp; split
  · omega
  · split
    · omega
    · rfl

/-- 4. The price that somebody reports now does not change the sum or the time counted so far. It counts only for
the time AFTER this observation, and only clamped. So a price that exists for one slot, or inside one transaction,
moves the average by at most `step` times the slots until the next observation. -/
theorem observe_sum_ignores_price (t : Twap) (now a b step : Nat) :
    (t.observe now a step).acc = (t.observe now b step).acc ∧
    (t.observe now a step).slots = (t.observe now b step).slots := by
  unfold Twap.observe; split <;> simp

/-- 5. An observation that is not later than the last one changes nothing. So nobody can count the same time twice. -/
theorem observe_same_slot (t : Twap) (now obs step : Nat) (old : now ≤ t.seen) : t.observe now obs step = t := by
  unfold Twap.observe; simp [old]

/-- 6. The time counted is exactly the time that passed. -/
theorem observe_slots (t : Twap) (now obs step : Nat) :
    (t.observe now obs step).slots + t.seen = t.slots + max now t.seen := by
  unfold Twap.observe; split
  · simp; omega
  · simp; omega

/-- Prices stay under a bound: the last counted price and the sum. -/
def Bounded (t : Twap) (cap : Nat) : Prop := t.last ≤ cap ∧ t.acc ≤ cap * t.slots

/-- 7. If every reported price is at most `cap`, the average is at most `cap`. With prices below 2^64 and fewer than
2^64 slots, the sum is below 2^128. -/
theorem observe_bounded (t : Twap) (now obs step cap : Nat) (h : Bounded t cap) (price : obs ≤ cap) :
    Bounded (t.observe now obs step) cap := by
  obtain ⟨h1, h2⟩ := h
  unfold Twap.observe; split
  · exact ⟨h1, h2⟩
  · refine ⟨?_, ?_⟩
    · show clamp t.last obs step ≤ cap
      unfold clamp; split
      · omega
      · split <;> omega
    · show t.acc + t.last * (now - t.seen) ≤ cap * (t.slots + (now - t.seen))
      have := Nat.mul_le_mul_right (now - t.seen) h1
      rw [Nat.mul_add]; omega

theorem start_bounded (price now cap : Nat) (h : price ≤ cap) : Bounded (Twap.start price now) cap := by
  simp [Bounded, Twap.start, h]

/-! ### What passes -/

/-- 8. A proposal that passes: both markets were read for at least the minimum time, and the average price of the
pass market, times the slots of both, is strictly higher than that of the fail market. A tie never passes. -/
theorem passes_means (r : Rule) (pass fail : Twap) (h : passes r pass fail = true) :
    r.minSlots ≤ pass.slots ∧ r.minSlots ≤ fail.slots ∧ fail.acc * pass.slots < pass.acc * fail.slots := by
  simp only [passes, readEnough, beats, Bool.and_eq_true, decide_eq_true_eq] at h
  obtain ⟨⟨a, b⟩, c⟩ := h
  refine ⟨a, b, ?_⟩
  have : fail.acc * pass.slots * 10000 ≤ fail.acc * pass.slots * (10000 + r.marginBps) :=
    Nat.mul_le_mul_left _ (by omega)
  have : fail.acc * pass.slots * 10000 < pass.acc * fail.slots * 10000 := by omega
  exact Nat.lt_of_mul_lt_mul_right this

/-- 9. Two markets with the same reading never pass, whatever the margin. -/
theorem same_reading_fails (r : Rule) (t : Twap) : passes r t t = false := by
  cases h : passes r t t with
  | false => rfl
  | true => exact absurd (passes_means r t t h).2.2 (Nat.lt_irrefl _)

/-- 10. A market that was not read for the minimum time decides nothing: the proposal does not pass. -/
theorem too_short_fails (r : Rule) (pass fail : Twap) (short : pass.slots < r.minSlots ∨ fail.slots < r.minSlots) :
    passes r pass fail = false := by
  cases h : passes r pass fail with
  | false => rfl
  | true => have := passes_means r pass fail h; omega

/-- 11. A higher margin never lets more pass. -/
theorem margin_monotone (r : Rule) (more : Nat) (pass fail : Twap)
    (h : passes { r with marginBps := r.marginBps + more } pass fail = true) : passes r pass fail = true := by
  simp only [passes, readEnough, beats, Bool.and_eq_true, decide_eq_true_eq] at h ⊢
  refine ⟨h.1, ?_⟩
  have : fail.acc * pass.slots * (10000 + r.marginBps) ≤ fail.acc * pass.slots * (10000 + (r.marginBps + more)) :=
    Nat.mul_le_mul_left _ (by omega)
  omega

/-! ### The life of a proposal -/

/-- 12. A new proposal is open, and its two markets start with the same reading. -/
theorem open_is_open (id kind target value now period price : Nat) :
    (Proposal.open id kind target value now period price).passed = OPEN ∧
    (Proposal.open id kind target value now period price).pass =
      (Proposal.open id kind target value now period price).fail := by
  simp [Proposal.open]

/-- 13. Reporting prices never decides, and never changes what the proposal would do. -/
theorem observe_keeps (p : Proposal) (r : Rule) (now a b : Nat) :
    (p.observe r now a b).passed = p.passed ∧ (p.observe r now a b).proposalId = p.proposalId ∧
    (p.observe r now a b).actionKind = p.actionKind ∧ (p.observe r now a b).targetKey = p.targetKey ∧
    (p.observe r now a b).newValue = p.newValue ∧ (p.observe r now a b).votingEndSlot = p.votingEndSlot := by
  unfold Proposal.observe; split <;> simp

/-- 14. A decided proposal takes no more prices. -/
theorem decided_ignores_prices (p : Proposal) (r : Rule) (now a b : Nat) (h : p.passed ≠ OPEN) :
    p.observe r now a b = p := by
  unfold Proposal.observe; simp [h]

/-- 15. No time after the end of the decision period is counted, however late the report comes. -/
theorem no_time_after_end (p : Proposal) (r : Rule) (now a b : Nat) (ok : p.pass.seen ≤ p.votingEndSlot) :
    (p.observe r now a b).pass.seen ≤ p.votingEndSlot := by
  have cap : capSlot p now ≤ p.votingEndSlot := by unfold capSlot; split <;> omega
  unfold Proposal.observe; split
  · show (p.pass.observe (capSlot p now) a r.step).seen ≤ _
    unfold Twap.observe; split
    · exact ok
    · exact cap
  · exact ok

/-- 16. A decision is written down only for an open proposal, and only when the decision period is over. -/
theorem finalize_when (p : Proposal) (r : Rule) (now : Nat) :
    (p.finalize r now).isSome ↔ p.passed = OPEN ∧ p.votingEndSlot ≤ now := by
  unfold Proposal.finalize; split <;> simp_all

/-- 17. The decision is "passed" or "failed", it is what the two readings say, and it changes nothing else that the
other programs read. -/
theorem finalize_effect (p q : Proposal) (r : Rule) (now : Nat) (h : p.finalize r now = some q) :
    (q.passed = PASSED ∨ q.passed = FAILED) ∧ (q.passed = PASSED ↔ passes r q.pass q.fail = true) ∧
    q.proposalId = p.proposalId ∧ q.actionKind = p.actionKind ∧ q.targetKey = p.targetKey ∧
    q.newValue = p.newValue ∧ q.votingEndSlot = p.votingEndSlot := by
  unfold Proposal.finalize at h
  split at h
  · have keeps := observe_keeps p r p.votingEndSlot p.pass.last p.fail.last
    injection h with h; subst h
    refine ⟨?_, ?_, keeps.2.1, keeps.2.2.1, keeps.2.2.2.1, keeps.2.2.2.2.1, keeps.2.2.2.2.2⟩
    · dsimp only; split <;> simp
    · dsimp only; split <;> simp_all [PASSED, FAILED]
  · cases h

/-- 18. A decision is final: a decided proposal cannot be decided again. -/
theorem decided_once (p q : Proposal) (r : Rule) (now later : Nat) (h : p.finalize r now = some q) :
    q.finalize r later = none := by
  have := (finalize_effect p q r now h).1
  unfold Proposal.finalize
  have : q.passed ≠ OPEN := by rcases this with e | e <;> simp [e, PASSED, FAILED, OPEN]
  simp [this]

/-- 19. The decision does not depend on who calls, or how late: the same proposal gives the same decision. -/
theorem finalize_any_time (p : Proposal) (r : Rule) (now later : Nat) (a : p.votingEndSlot ≤ now)
    (b : p.votingEndSlot ≤ later) : p.finalize r now = p.finalize r later := by
  unfold Proposal.finalize; simp [a, b]

/-- 20. Two markets with the same reading at the end fail. A proposal that nobody traded, so both markets stayed at
the starting price, is one of them: doing nothing never passes a proposal. -/
theorem same_markets_fail (p q : Proposal) (r : Rule) (now : Nat) (same : p.pass = p.fail)
    (h : p.finalize r now = some q) : q.passed = FAILED := by
  unfold Proposal.finalize at h
  split at h
  · injection h with h; subst h
    have eq : (p.observe r p.votingEndSlot p.pass.last p.fail.last).pass =
        (p.observe r p.votingEndSlot p.pass.last p.fail.last).fail := by
      unfold Proposal.observe; split
      · show p.pass.observe _ p.pass.last r.step = p.fail.observe _ p.fail.last r.step
        rw [same]
      · exact same
    dsimp only
    rw [eq, same_reading_fails]; rfl
  · cases h

theorem untouched_fails (r : Rule) (id kind target value now period price later : Nat) (q : Proposal)
    (h : (Proposal.open id kind target value now period price).finalize r later = some q) : q.passed = FAILED :=
  same_markets_fail _ q r later (open_is_open id kind target value now period price).2 h

end PercGov
