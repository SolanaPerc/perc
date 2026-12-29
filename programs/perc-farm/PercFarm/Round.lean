import PercFarm.Rewards

/-!
# Accounting for a single fixed round

Accounts are natural-number identifiers. The caller supplies an authenticated owner and a
nondecreasing slot. There are no external token transfers in this model. A successful exit
returns a new ledger and a payment instruction, not a signature or a transaction.
-/
set_option autoImplicit false
namespace PercFarm

structure Terms where
  sponsor : Nat
  budget : Nat
  start : Nat
  duration : Nat

abbrev Book := List (Nat × Nat)

def principal (xs : Book) : Nat := (xs.map Prod.snd).sum

def stake (who : Nat) (xs : Book) : Nat :=
  (xs.map fun p => if p.1 = who then p.2 else 0).sum

def clearOwner (who : Nat) (xs : Book) : Book := xs.filter fun p => p.1 != who

theorem principal_split (who : Nat) (xs : Book) :
    principal (clearOwner who xs) + stake who xs = principal xs := by
  induction xs with
  | nil => simp [principal, stake, clearOwner]
  | cons p xs ih =>
    unfold principal stake clearOwner at *
    by_cases h : p.1 = who <;> simp [h] <;> omega

theorem cleared_stake (who : Nat) (xs : Book) : stake who (clearOwner who xs) = 0 := by
  induction xs with
  | nil => rfl
  | cons p xs ih =>
    unfold stake clearOwner at *
    by_cases h : p.1 = who <;> simp [h, ih]

structure Ledger where
  positions : Book := []
  released : Nat := 0  -- principal returned at or after the start
  paid : Nat := 0      -- rewards sent to participants
  lastSlot : Nat := 0
  closed : Bool := false
  deriving Repr, DecidableEq

def Ledger.total (l : Ledger) := principal l.positions + l.released

/-- The funded budget covers rewards already paid, including their share of the frozen total. -/
def Covered (r : Terms) (l : Ledger) : Prop :=
  l.paid ≤ r.budget ∧ l.paid * l.total ≤ r.budget * l.released

theorem initially_covered (r : Terms) : Covered r {} := by simp [Covered]

def enroll (r : Terms) (l : Ledger) (who amount slot : Nat) : Option Ledger :=
  if l.closed = false ∧ l.lastSlot ≤ slot ∧ slot < r.start ∧ 0 < amount ∧
      stake who l.positions = 0 ∧ l.released = 0 ∧ l.paid = 0 then
    some {l with positions := (who, amount) :: l.positions, lastSlot := slot}
  else none

theorem enroll_rules (r : Terms) (l next : Ledger) (who amount slot : Nat)
    (h : enroll r l who amount slot = some next) :
    slot < r.start ∧ stake who l.positions = 0 ∧
    principal next.positions = principal l.positions + amount ∧ Covered r next := by
  unfold enroll at h
  split at h
  · rename_i hg
    cases h
    obtain ⟨_, _, he, _, hs, _, hp⟩ := hg
    simp [principal, he, hs, Covered, hp, Nat.add_comm]
  · contradiction

structure Payment where
  owner : Nat
  principal : Nat
  bonus : Nat
  deriving Repr, DecidableEq

def earned (r : Terms) (l : Ledger) (who slot : Nat) : Nat :=
  reward r.budget (stake who l.positions) l.total r.start r.duration slot

def afterExit (r : Terms) (l : Ledger) (who slot : Nat) : Ledger :=
  {l with
    positions := clearOwner who l.positions
    released := l.released + if r.start ≤ slot then stake who l.positions else 0
    paid := l.paid + earned r l who slot
    lastSlot := slot}

def withdraw (r : Terms) (l : Ledger) (who slot : Nat) : Option (Ledger × Payment) :=
  if l.closed = false ∧ l.lastSlot ≤ slot ∧ 0 < stake who l.positions then
    some (afterExit r l who slot, ⟨who, stake who l.positions, earned r l who slot⟩)
  else none

theorem frozen_total (r : Terms) (l : Ledger) (who slot : Nat) (h : r.start ≤ slot) :
    (afterExit r l who slot).total = l.total := by
  have hs := principal_split who l.positions
  simp [Ledger.total, afterExit, h]
  omega

theorem before_start (r : Terms) (l : Ledger) (who slot : Nat) (h : slot < r.start) :
    earned r l who slot = 0 ∧
    (afterExit r l who slot).total + stake who l.positions = l.total := by
  have hs := principal_split who l.positions
  exact ⟨before_or_at_start _ _ _ _ _ _ (Nat.le_of_lt h), by
    simp [Ledger.total, afterExit, Nat.not_le_of_lt h]
    omega⟩

theorem exit_covered (r : Terms) (l : Ledger) (who slot : Nat) (hc : Covered r l) :
    Covered r (afterExit r l who slot) := by
  obtain ⟨hb, hpaid⟩ := hc
  by_cases h : r.start ≤ slot
  · have hbonus : earned r l who slot * l.total ≤ r.budget * stake who l.positions :=
      reward_bound ..
    have hnew : (l.paid + earned r l who slot) * l.total ≤
        r.budget * (l.released + stake who l.positions) := by
      rw [Nat.add_mul, Nat.mul_add]
      exact Nat.add_le_add hpaid hbonus
    unfold Covered
    rw [frozen_total _ _ _ _ h]
    simp only [afterExit, h]
    refine ⟨?_, hnew⟩
    rcases Nat.eq_zero_or_pos l.total with hz | hp
    · simp [earned, hz, zero_total, hb]
    · have hs := principal_split who l.positions
      have ht : l.released + stake who l.positions ≤ l.total := by unfold Ledger.total; omega
      exact Nat.le_of_mul_le_mul_right (Nat.le_trans hnew (Nat.mul_le_mul_left r.budget ht)) hp
  · obtain ⟨hz, ht⟩ := before_start r l who slot (Nat.lt_of_not_le h)
    have hle : (afterExit r l who slot).total ≤ l.total := by omega
    have hnew := Nat.le_trans (Nat.mul_le_mul_left l.paid hle) hpaid
    simp [Covered, afterExit, hz, h, hb] at hnew ⊢
    exact hnew

/-- A successful exit sends the entire principal once. Only its reward reduces the budget. -/
theorem exit_conserves (r : Terms) (l next : Ledger) (p : Payment) (who slot : Nat)
    (hc : Covered r l) (h : withdraw r l who slot = some (next, p)) :
    p.owner = who ∧ p.principal = stake who l.positions ∧ p.bonus = earned r l who slot ∧
    principal next.positions + p.principal = principal l.positions ∧
    r.budget - next.paid + p.bonus = r.budget - l.paid ∧ Covered r next := by
  unfold withdraw at h
  split at h
  · cases h
    have hn := exit_covered r l who slot hc
    refine ⟨rfl, rfl, rfl, principal_split .., ?_, hn⟩
    have hb := hn.1
    simp only [afterExit] at hb ⊢
    omega
  · contradiction

theorem no_second_withdrawal (r : Terms) (l next : Ledger) (p : Payment) (who slot later : Nat)
    (h : withdraw r l who slot = some (next, p)) : withdraw r next who later = none := by
  unfold withdraw at h
  split at h
  · cases h
    simp [withdraw, afterExit, cleared_stake]
  · contradiction

/-- The sponsor reclaims the unused part of the original prefunding. -/
def refund (r : Terms) (l : Ledger) (caller slot : Nat) : Option (Ledger × Payment) :=
  if caller = r.sponsor ∧ l.closed = false ∧ l.lastSlot ≤ slot ∧ r.start + r.duration ≤ slot ∧ l.positions = [] then
    some ({l with lastSlot := slot, closed := true}, ⟨r.sponsor, 0, r.budget - l.paid⟩)
  else none

theorem refund_rules (r : Terms) (l next : Ledger) (p : Payment) (caller slot later : Nat)
    (hc : Covered r l) (h : refund r l caller slot = some (next, p)) :
    caller = r.sponsor ∧ r.start + r.duration ≤ slot ∧ l.positions = [] ∧ p.owner = r.sponsor ∧
    p.principal = 0 ∧ l.paid + p.bonus = r.budget ∧ refund r next caller later = none := by
  unfold refund at h
  split at h
  · rename_i hg
    cases h
    exact ⟨hg.1, hg.2.2.2.1, hg.2.2.2.2, rfl, rfl, Nat.add_sub_of_le hc.1, by simp [refund]⟩
  · contradiction

-- Two participants, an early exit and a late exit. The second participant still receives only
-- 75 units. The 14 units of rounding and unearned rewards return to the sponsor.
private def demo : Terms := ⟨9, 101, 10, 8⟩
private def exampleRound : Option (Payment × Payment × Payment) := do
  let l ← enroll demo {} 1 1 2
  let l ← enroll demo l 2 3 5
  let (l, first) ← withdraw demo l 1 14
  let (l, second) ← withdraw demo l 2 30
  let (_, remainder) ← refund demo l 9 30
  return (first, second, remainder)

example : exampleRound = some (⟨1, 1, 12⟩, ⟨2, 3, 75⟩, ⟨9, 0, 14⟩) := by decide
example : enroll demo {} 1 5 10 = none := by decide
example : refund demo { positions := [(1, 5)] } 9 999 = none := by decide

end PercFarm
