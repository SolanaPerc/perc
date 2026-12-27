import PercGov.Promises

/-!
# The rules in 64-bit numbers

A Solana program has no natural numbers, only 64-bit words that wrap around. This file states the rules again with
64-bit words, the way the program computes them, and proves that they give exactly the results of `Proposal.lean`.

To make every sum and product fit, prices are capped at `CAP` (a higher report counts as `CAP`), a decision period is
at most `CAP` slots, a step is at most `CAP`, and a margin is at most 100%. Both markets are always read in the same
slot, so one count of slots serves both.
-/
set_option autoImplicit false

namespace PercGov

/-- 2^24. The highest price, the longest decision period in slots, and the largest step. -/
abbrev CAP : Nat := 16777216
abbrev CAP64 : UInt64 := 16777216

structure Rule64 where
  marginBps : UInt64
  minSlots : UInt64
  step : UInt64

/-- The rule that it stands for. -/
def Rule64.spec (r : Rule64) : Rule :=
  { marginBps := r.marginBps.toNat, minSlots := r.minSlots.toNat, step := r.step.toNat }

/-- A rule that a realm may have. -/
def Rule64.Ok (r : Rule64) : Prop := r.marginBps.toNat ≤ 10000 ∧ r.step.toNat ≤ CAP

/-- The part of a proposal that decides, as the program stores it. -/
structure M64 where
  passed : UInt8
  endSlot : UInt64
  seen : UInt64
  slots : UInt64
  passLast : UInt64
  passAcc : UInt64
  failLast : UInt64
  failAcc : UInt64

@[inline] def cap64 (x : UInt64) : UInt64 := if x ≤ CAP64 then x else CAP64

@[inline] def clamp64 (last obs step : UInt64) : UInt64 :=
  if last + step < obs then last + step
  else if obs + step < last then last - step
  else obs

@[inline] def M64.observe (m : M64) (r : Rule64) (now a b : UInt64) : M64 :=
  if m.passed = 0 then
    let slot := if now ≤ m.endSlot then now else m.endSlot
    if slot ≤ m.seen then m
    else
      { m with seen := slot, slots := m.slots + (slot - m.seen)
               passAcc := m.passAcc + m.passLast * (slot - m.seen)
               passLast := clamp64 m.passLast (cap64 a) r.step
               failAcc := m.failAcc + m.failLast * (slot - m.seen)
               failLast := clamp64 m.failLast (cap64 b) r.step }
  else m

@[inline] def passes64 (r : Rule64) (m : M64) : Bool :=
  decide (r.minSlots ≤ m.slots) && decide (m.failAcc * (10000 + r.marginBps) < m.passAcc * 10000)

def M64.finalize (m : M64) (r : Rule64) (now : UInt64) : Option M64 :=
  if m.passed = 0 ∧ m.endSlot ≤ now then
    let q := m.observe r m.endSlot m.passLast m.failLast
    some { q with passed := if passes64 r q then 1 else 3 }
  else none

/-! ### What the words stand for -/

/-- `m` stands for the proposal `p`, and `p` is in the range where nothing wraps. -/
structure Rep (m : M64) (p : Proposal) : Prop where
  passed : m.passed.toNat = p.passed
  endSlot : m.endSlot.toNat = p.votingEndSlot
  seenP : m.seen.toNat = p.pass.seen
  seenF : m.seen.toNat = p.fail.seen
  slotsP : m.slots.toNat = p.pass.slots
  slotsF : m.slots.toNat = p.fail.slots
  passLast : m.passLast.toNat = p.pass.last
  passAcc : m.passAcc.toNat = p.pass.acc
  failLast : m.failLast.toNat = p.fail.last
  failAcc : m.failAcc.toNat = p.fail.acc
  boundP : Bounded p.pass CAP
  boundF : Bounded p.fail CAP
  seenEnd : p.pass.seen ≤ p.votingEndSlot
  time : p.pass.slots + (p.votingEndSlot - p.pass.seen) ≤ CAP

/-! ### Small facts about words -/

theorem ifPos {c : Prop} [Decidable c] {α : Sort _} {a b : α} (h : c) : (if c then a else b) = a := by simp [h]
theorem ifNeg {c : Prop} [Decidable c] {α : Sort _} {a b : α} (h : ¬ c) : (if c then a else b) = b := by simp [h]

theorem add64 (a b : UInt64) (h : a.toNat + b.toNat < 2 ^ 64) : (a + b).toNat = a.toNat + b.toNat := by
  rw [UInt64.toNat_add]; exact Nat.mod_eq_of_lt h

theorem mul64 (a b : UInt64) (h : a.toNat * b.toNat < 2 ^ 64) : (a * b).toNat = a.toNat * b.toNat := by
  rw [UInt64.toNat_mul]; exact Nat.mod_eq_of_lt h

theorem sub64 (a b : UInt64) (h : b.toNat ≤ a.toNat) : (a - b).toNat = a.toNat - b.toNat :=
  UInt64.toNat_sub_of_le _ _ (UInt64.le_iff_toNat_le.mpr h)

theorem cap64_spec (x : UInt64) : (cap64 x).toNat = min x.toNat CAP := by
  have hc : CAP = 16777216 := rfl
  have hc' : CAP64.toNat = 16777216 := rfl
  unfold cap64
  by_cases h : x ≤ CAP64
  · have : x.toNat ≤ CAP := UInt64.le_iff_toNat_le.mp h
    simp [h]; omega
  · have : ¬ x.toNat ≤ CAP := fun c => h (UInt64.le_iff_toNat_le.mpr c)
    simp [h]; omega

theorem clamp64_spec (last obs step : UInt64) (hl : last.toNat ≤ CAP) (ho : obs.toNat ≤ CAP)
    (hs : step.toNat ≤ CAP) : (clamp64 last obs step).toNat = clamp last.toNat obs.toNat step.toNat := by
  have hc : CAP = 16777216 := rfl
  have e1 : (last + step).toNat = last.toNat + step.toNat := add64 _ _ (by omega)
  have e2 : (obs + step).toNat = obs.toNat + step.toNat := add64 _ _ (by omega)
  unfold clamp64 clamp
  by_cases c1 : last + step < obs
  · have n1 : last.toNat + step.toNat < obs.toNat := by rw [UInt64.lt_iff_toNat_lt, e1] at c1; exact c1
    simp [c1, n1, e1]
  · have n1 : ¬ last.toNat + step.toNat < obs.toNat := by rw [UInt64.lt_iff_toNat_lt, e1] at c1; exact c1
    by_cases c2 : obs + step < last
    · have n2 : obs.toNat + step.toNat < last.toNat := by rw [UInt64.lt_iff_toNat_lt, e2] at c2; exact c2
      simp [c1, c2, n1, n2, sub64 last step (by omega)]
    · have n2 : ¬ obs.toNat + step.toNat < last.toNat := by rw [UInt64.lt_iff_toNat_lt, e2] at c2; exact c2
      simp [c1, c2, n1, n2]

theorem open_of_rep {m : M64} {p : Proposal} (h : Rep m p) : m.passed = 0 ↔ p.passed = OPEN := by
  constructor
  · intro e; have := h.passed; rw [e] at this; simpa [OPEN] using this.symm
  · intro e; have := h.passed; rw [e] at this; exact UInt8.toNat_inj.mp (by simpa [OPEN] using this)

/-! ### The program's steps are the rules' steps -/

/-- 1. Reporting prices: the words after the step stand for the proposal after the step of `Proposal.observe`, with
each reported price capped at `CAP`. No sum or product wraps. -/
theorem observe_rep (m : M64) (p : Proposal) (r : Rule64) (now a b : UInt64) (h : Rep m p) (ok : r.Ok) :
    Rep (m.observe r now a b) (p.observe r.spec now.toNat (min a.toNat CAP) (min b.toNat CAP)) := by
  have hc : CAP = 16777216 := rfl
  by_cases hp : m.passed = 0
  case neg =>
    have np : p.passed ≠ OPEN := fun e => hp ((open_of_rep h).mpr e)
    rw [decided_ignores_prices _ _ _ _ _ np]
    unfold M64.observe; rw [ifNeg hp]; exact h
  case pos =>
    have po : p.passed = OPEN := (open_of_rep h).mp hp
    -- the slot that counts
    have slotEq : (if now ≤ m.endSlot then now else m.endSlot).toNat = capSlot p now.toNat := by
      unfold capSlot
      by_cases c : now ≤ m.endSlot
      · have : now.toNat ≤ p.votingEndSlot := by rw [← h.endSlot]; exact UInt64.le_iff_toNat_le.mp c
        rw [ifPos c, ifPos this]
      · have : ¬ now.toNat ≤ p.votingEndSlot := by
          rw [← h.endSlot]; exact fun x => c (UInt64.le_iff_toNat_le.mpr x)
        rw [ifNeg c, ifNeg this, h.endSlot]
    have capLe : capSlot p now.toNat ≤ p.votingEndSlot := by unfold capSlot; split <;> omega
    have specEq : p.observe r.spec now.toNat (min a.toNat CAP) (min b.toNat CAP) =
        { p with pass := p.pass.observe (capSlot p now.toNat) (min a.toNat CAP) r.step.toNat,
                 fail := p.fail.observe (capSlot p now.toNat) (min b.toNat CAP) r.step.toNat } := by
      unfold Proposal.observe; rw [ifPos po]; rfl
    rw [specEq]
    unfold M64.observe; rw [ifPos hp]
    generalize hslot : (if now ≤ m.endSlot then now else m.endSlot) = slot at slotEq
    generalize capSlot p now.toNat = S at slotEq capLe
    by_cases hs : slot ≤ m.seen
    case pos =>
      have sp : S ≤ p.pass.seen := by rw [← slotEq, ← h.seenP]; exact UInt64.le_iff_toNat_le.mp hs
      have sf : S ≤ p.fail.seen := by rw [← h.seenF, h.seenP]; exact sp
      simp only [ifPos hs]
      rw [observe_same_slot _ _ _ _ sp, observe_same_slot _ _ _ _ sf]
      exact h
    case neg =>
      have sp : ¬ S ≤ p.pass.seen := by
        rw [← slotEq, ← h.seenP]; exact fun x => hs (UInt64.le_iff_toNat_le.mpr x)
      have sf : ¬ S ≤ p.fail.seen := by rw [← h.seenF, h.seenP]; exact sp
      simp only [ifNeg hs]
      have seenS : m.seen.toNat ≤ slot.toNat := by rw [slotEq, h.seenP]; omega
      have dt : (slot - m.seen).toNat = S - p.pass.seen := by rw [sub64 _ _ seenS, slotEq, h.seenP]
      have dtF : S - p.fail.seen = S - p.pass.seen := by rw [← h.seenF, h.seenP]
      have t := h.time
      have dtCap : S - p.pass.seen ≤ 16777216 := by omega
      have slF : p.fail.slots = p.pass.slots := by rw [← h.slotsF, h.slotsP]
      obtain ⟨lp, ap⟩ := h.boundP
      obtain ⟨lf, af⟩ := h.boundF
      have mp := Nat.mul_le_mul lp dtCap
      have mf := Nat.mul_le_mul lf dtCap
      have sl : p.pass.slots ≤ 16777216 := by omega
      have ap' := Nat.le_trans ap (Nat.mul_le_mul_left CAP sl)
      have af' := Nat.le_trans af (Nat.mul_le_mul_left CAP (slF ▸ sl))
      have pm : (m.passLast * (slot - m.seen)).toNat = p.pass.last * (S - p.pass.seen) := by
        rw [mul64 _ _ (by rw [h.passLast, dt]; omega), h.passLast, dt]
      have fm : (m.failLast * (slot - m.seen)).toNat = p.fail.last * (S - p.pass.seen) := by
        rw [mul64 _ _ (by rw [h.failLast, dt]; omega), h.failLast, dt]
      have bp := observe_bounded p.pass S (min a.toNat CAP) r.step.toNat CAP ⟨lp, ap⟩ (Nat.min_le_right _ _)
      have bf := observe_bounded p.fail S (min b.toNat CAP) r.step.toNat CAP ⟨lf, af⟩ (Nat.min_le_right _ _)
      simp only [Twap.observe, ifNeg sp, ifNeg sf] at bp bf ⊢
      refine { passed := h.passed, endSlot := h.endSlot, seenP := slotEq, seenF := slotEq, slotsP := ?_,
               slotsF := ?_, passLast := ?_, passAcc := ?_, failLast := ?_, failAcc := ?_, boundP := bp,
               boundF := bf, seenEnd := capLe, time := ?_ }
      · show (m.slots + (slot - m.seen)).toNat = _
        rw [add64 _ _ (by rw [h.slotsP, dt]; omega), h.slotsP, dt]
      · show (m.slots + (slot - m.seen)).toNat = _
        rw [add64 _ _ (by rw [h.slotsP, dt]; omega), h.slotsP, dt, slF, dtF]
      · show (clamp64 m.passLast (cap64 a) r.step).toNat = _
        rw [clamp64_spec _ _ _ (by rw [h.passLast]; exact lp) (by rw [cap64_spec]; exact Nat.min_le_right _ _) ok.2,
          h.passLast, cap64_spec]
      · show (m.passAcc + m.passLast * (slot - m.seen)).toNat = _
        rw [add64 _ _ (by rw [h.passAcc, pm]; omega), h.passAcc, pm]
      · show (clamp64 m.failLast (cap64 b) r.step).toNat = _
        rw [clamp64_spec _ _ _ (by rw [h.failLast]; exact lf) (by rw [cap64_spec]; exact Nat.min_le_right _ _) ok.2,
          h.failLast, cap64_spec]
      · show (m.failAcc + m.failLast * (slot - m.seen)).toNat = _
        rw [add64 _ _ (by rw [h.failAcc, fm]; omega), h.failAcc, fm, dtF]
      · show p.pass.slots + (S - p.pass.seen) + (p.votingEndSlot - S) ≤ CAP
        omega

/-- 2. What passes: the program's test, with one count of slots and no division, is the rule's test. -/
theorem passes64_spec (m : M64) (p : Proposal) (r : Rule64) (h : Rep m p) (ok : r.Ok) :
    passes64 r m = passes r.spec p.pass p.fail := by
  have hc : CAP = 16777216 := rfl
  have slF : p.fail.slots = p.pass.slots := by rw [← h.slotsF, h.slotsP]
  obtain ⟨_, ap⟩ := h.boundP
  obtain ⟨_, af⟩ := h.boundF
  have t := h.time
  have sl : p.pass.slots ≤ 16777216 := by omega
  have ap' := Nat.le_trans ap (Nat.mul_le_mul_left CAP sl)
  have af' := Nat.le_trans af (Nat.mul_le_mul_left CAP (slF ▸ sl))
  have mg := ok.1
  have k : (10000 + r.marginBps).toNat = 10000 + r.marginBps.toNat := by
    rw [add64 _ _ (by simp; omega)]; rfl
  have fb := Nat.mul_le_mul af' (show 10000 + r.marginBps.toNat ≤ 20000 by omega)
  have lhs : (m.failAcc * (10000 + r.marginBps)).toNat = p.fail.acc * (10000 + r.marginBps.toNat) := by
    rw [mul64 _ _ (by rw [h.failAcc, k]; omega), h.failAcc, k]
  have rhs : (m.passAcc * 10000).toNat = p.pass.acc * 10000 := by
    rw [mul64 _ _ (by rw [h.passAcc]; simp; omega), h.passAcc]; rfl
  rw [Bool.eq_iff_iff]
  simp only [passes64, passes, readEnough, beats, Rule64.spec, Bool.and_eq_true, decide_eq_true_eq,
    UInt64.le_iff_toNat_le, UInt64.lt_iff_toNat_lt, lhs, rhs, h.slotsP, slF]
  have shape : p.fail.acc * p.pass.slots * (10000 + r.marginBps.toNat) =
      p.fail.acc * (10000 + r.marginBps.toNat) * p.pass.slots := by
    rw [Nat.mul_assoc, Nat.mul_comm p.pass.slots, ← Nat.mul_assoc]
  have shape2 : p.pass.acc * p.pass.slots * 10000 = p.pass.acc * 10000 * p.pass.slots := by
    rw [Nat.mul_assoc, Nat.mul_comm p.pass.slots, ← Nat.mul_assoc]
  rw [shape, shape2]
  by_cases z : p.pass.slots = 0
  · have a0 : p.pass.acc = 0 := by rw [z] at ap; omega
    have f0 : p.fail.acc = 0 := by rw [slF, z] at af; omega
    simp [z, a0, f0]
  · have pos : 0 < p.pass.slots := Nat.pos_of_ne_zero z
    constructor
    · rintro ⟨a, b⟩; exact ⟨⟨decide_eq_true a, a⟩, Nat.mul_lt_mul_of_pos_right b pos⟩
    · rintro ⟨⟨_, a⟩, b⟩; exact ⟨a, Nat.lt_of_mul_lt_mul_right b⟩

/-- 3. The decision is refused by the program exactly when the rules refuse it. -/
theorem finalize_none (m : M64) (p : Proposal) (r : Rule64) (now : UInt64) (h : Rep m p) :
    m.finalize r now = none ↔ p.finalize r.spec now.toNat = none := by
  have e : (m.passed = 0 ∧ m.endSlot ≤ now) ↔ (p.passed = OPEN ∧ p.votingEndSlot ≤ now.toNat) := by
    rw [open_of_rep h, UInt64.le_iff_toNat_le, h.endSlot]
  unfold M64.finalize Proposal.finalize
  by_cases c : m.passed = 0 ∧ m.endSlot ≤ now
  · rw [ifPos c, ifPos (e.mp c)]; simp
  · rw [ifNeg c, ifNeg (fun x => c (e.mpr x))]; simp

/-- 4. A decision that the program writes is the decision of the rules: the words after it stand for the proposal
after `Proposal.finalize`, and `passed` is 1 exactly when the rules say "passed", else 3. -/
theorem finalize_rep (m q : M64) (p : Proposal) (r : Rule64) (now : UInt64) (h : Rep m p) (ok : r.Ok)
    (done : m.finalize r now = some q) : ∃ p', p.finalize r.spec now.toNat = some p' ∧ Rep q p' := by
  have e : (m.passed = 0 ∧ m.endSlot ≤ now) ↔ (p.passed = OPEN ∧ p.votingEndSlot ≤ now.toNat) := by
    rw [open_of_rep h, UInt64.le_iff_toNat_le, h.endSlot]
  unfold M64.finalize at done
  by_cases c : m.passed = 0 ∧ m.endSlot ≤ now
  · rw [ifPos c] at done
    injection done with done; subst done
    have step := observe_rep m p r m.endSlot m.passLast m.failLast h ok
    rw [h.endSlot, h.passLast, h.failLast, Nat.min_eq_left h.boundP.1, Nat.min_eq_left h.boundF.1] at step
    refine ⟨_, by unfold Proposal.finalize; rw [ifPos (e.mp c)], ?_⟩
    have same := passes64_spec _ _ r step ok
    refine { passed := ?_, endSlot := step.endSlot, seenP := step.seenP, seenF := step.seenF,
             slotsP := step.slotsP, slotsF := step.slotsF, passLast := step.passLast, passAcc := step.passAcc,
             failLast := step.failLast, failAcc := step.failAcc, boundP := step.boundP, boundF := step.boundF,
             seenEnd := step.seenEnd, time := step.time }
    show (if passes64 r _ then (1 : UInt8) else 3).toNat = if passes r.spec _ _ then PASSED else FAILED
    rw [same]; split <;> rfl
  · rw [ifNeg c] at done; cases done

/-- A new proposal as the program writes it. -/
def M64.open (now period price : UInt64) : M64 :=
  { passed := 0, endSlot := now + period, seen := now, slots := 0, passLast := price, passAcc := 0,
    failLast := price, failAcc := 0 }

/-- 5. A new proposal: if the period is at most `CAP` slots, the starting price at most `CAP`, and the end does not
wrap past the largest slot, the words stand for `Proposal.open`. -/
theorem open_rep (id kind target value : Nat) (now period price : UInt64) (fits : now.toNat + period.toNat < 2 ^ 64)
    (short : period.toNat ≤ CAP) (low : price.toNat ≤ CAP) :
    Rep (M64.open now period price) (Proposal.open id kind target value now.toNat period.toNat price.toNat) := by
  refine { passed := rfl, endSlot := add64 _ _ fits, seenP := rfl, seenF := rfl, slotsP := rfl, slotsF := rfl,
           passLast := rfl, passAcc := rfl, failLast := rfl, failAcc := rfl,
           boundP := start_bounded _ _ _ low, boundF := start_bounded _ _ _ low, seenEnd := ?_, time := ?_ }
  · show now.toNat ≤ now.toNat + period.toNat; omega
  · show 0 + (now.toNat + period.toNat - now.toNat) ≤ CAP; omega

/-- The decision as the program computes it, once it has checked that the proposal is open and its period over. -/
@[inline] def M64.decided (m : M64) (r : Rule64) : M64 :=
  let q := m.observe r m.endSlot m.passLast m.failLast
  { q with passed := if passes64 r q then 1 else 3 }

/-- 6. That is `finalize`, whenever `finalize` is not refused. -/
theorem finalize_decided (m : M64) (r : Rule64) (now : UInt64) (isOpen : m.passed = 0) (over : m.endSlot ≤ now) :
    m.finalize r now = some (m.decided r) := by
  unfold M64.finalize M64.decided; rw [ifPos ⟨isOpen, over⟩]

/-! ### The whole life of a proposal -/

/-- Reports of prices, one after the other: the slot of the report, the pass price, the fail price. -/
def M64.reports (m : M64) (r : Rule64) : List (UInt64 × UInt64 × UInt64) → M64
  | [] => m
  | (now, a, b) :: rest => (m.observe r now a b).reports r rest

/-- The same in the rules. -/
def Proposal.reports (p : Proposal) (r : Rule) : List (Nat × Nat × Nat) → Proposal
  | [] => p
  | (now, a, b) :: rest => (p.observe r now a b).reports r rest

/-- The reports as the rules see them: each price capped at `CAP`. -/
def capped (xs : List (UInt64 × UInt64 × UInt64)) : List (Nat × Nat × Nat) :=
  xs.map fun x => (x.1.toNat, min x.2.1.toNat CAP, min x.2.2.toNat CAP)

/-- 7. Any number of reports, in any slots and with any prices: the program's words keep standing for the proposal
of the rules. -/
theorem reports_rep (r : Rule64) (ok : r.Ok) (xs : List (UInt64 × UInt64 × UInt64)) :
    ∀ (m : M64) (p : Proposal), Rep m p → Rep (m.reports r xs) (p.reports r.spec (capped xs)) := by
  induction xs with
  | nil => intro m p h; exact h
  | cons x rest ih =>
    intro m p h
    obtain ⟨now, a, b⟩ := x
    exact ih _ _ (observe_rep m p r now a b h ok)

/-- 8. From opening to the decision. A proposal is opened, prices are reported any number of times, and the program
writes a decision. Then the rules decide the same proposal with the same reports, and the program's decision is the
rules' decision. So every promise of `Promises.lean` about a decision holds for the decision that the program
writes. -/
theorem life_rep (id kind target value : Nat) (now period price : UInt64) (r : Rule64) (ok : r.Ok)
    (fits : now.toNat + period.toNat < 2 ^ 64) (short : period.toNat ≤ CAP) (low : price.toNat ≤ CAP)
    (xs : List (UInt64 × UInt64 × UInt64)) (later : UInt64) (q : M64)
    (done : ((M64.open now period price).reports r xs).finalize r later = some q) :
    ∃ p', ((Proposal.open id kind target value now.toNat period.toNat price.toNat).reports r.spec
        (capped xs)).finalize r.spec later.toNat = some p' ∧ Rep q p' :=
  finalize_rep _ q _ r later
    (reports_rep r ok xs _ _ (open_rep id kind target value now period price fits short low)) ok done

/-- 9. In particular the program writes "passed" exactly when the rules say "passed". -/
theorem life_passed (id kind target value : Nat) (now period price : UInt64) (r : Rule64) (ok : r.Ok)
    (fits : now.toNat + period.toNat < 2 ^ 64) (short : period.toNat ≤ CAP) (low : price.toNat ≤ CAP)
    (xs : List (UInt64 × UInt64 × UInt64)) (later : UInt64) (q : M64)
    (done : ((M64.open now period price).reports r xs).finalize r later = some q) :
    ∃ p', ((Proposal.open id kind target value now.toNat period.toNat price.toNat).reports r.spec
        (capped xs)).finalize r.spec later.toNat = some p' ∧ (q.passed = 1 ↔ p'.passed = PASSED) := by
  obtain ⟨p', decided, stands⟩ := life_rep id kind target value now period price r ok fits short low xs later q done
  refine ⟨p', decided, ?_⟩
  have same := stands.passed
  constructor
  · intro e; rw [e] at same; exact same.symm
  · intro e; rw [e] at same; exact UInt8.toNat_inj.mp same

/-- 10. A proposal with no report of prices fails, in the program too. -/
theorem life_untouched_fails (now period price : UInt64) (r : Rule64) (ok : r.Ok)
    (fits : now.toNat + period.toNat < 2 ^ 64) (short : period.toNat ≤ CAP) (low : price.toNat ≤ CAP)
    (later : UInt64) (q : M64) (done : (M64.open now period price).finalize r later = some q) : q.passed = 3 := by
  obtain ⟨p', decided, stands⟩ := life_rep 0 0 0 0 now period price r ok fits short low [] later q done
  have failed := untouched_fails _ _ _ _ _ _ _ _ _ p' decided
  have same := stands.passed
  rw [failed] at same
  exact UInt8.toNat_inj.mp same

end PercGov
