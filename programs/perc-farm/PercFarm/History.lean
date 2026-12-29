import PercFarm.Round

/-!
# All successful calls in one round

Terms are fixed for a history. Failed calls leave the state unchanged. A history can be
empty or can append any successful enrollment, withdrawal, or sponsor refund.
-/
set_option autoImplicit false
namespace PercFarm

inductive History (r : Terms) (first : Ledger) : Ledger → Prop where
  | initial : History r first first
  | enter {l next who amount slot} : History r first l →
      enroll r l who amount slot = some next → History r first next
  | exit {l next who slot p} : History r first l →
      withdraw r l who slot = some (next, p) → History r first next
  | close {l next caller slot p} : History r first l →
      refund r l caller slot = some (next, p) → History r first next

theorem funded_throughout (r : Terms) (l : Ledger) (h : History r {} l) : Covered r l := by
  induction h with
  | initial => exact initially_covered r
  | enter _ he _ => exact (enroll_rules _ _ _ _ _ _ he).2.2.2
  | exit _ hx ih => exact (exit_conserves _ _ _ _ _ _ ih hx).2.2.2.2.2
  | close _ hc ih =>
    unfold refund at hc
    split at hc
    · cases hc
      exact ih
    · contradiction

theorem clearing_cannot_increase_stake (who other : Nat) (xs : Book) :
    stake who (clearOwner other xs) ≤ stake who xs := by
  induction xs with
  | nil => exact Nat.le_refl _
  | cons p xs ih =>
    unfold stake clearOwner at *
    by_cases h : p.1 = other <;> simp [h] <;> omega

/-- Once the round starts every continuation preserves the denominator and an empty position. -/
theorem stays_out (r : Terms) (first l : Ledger) (who : Nat)
    (history : History r first l) (hs : r.start ≤ first.lastSlot)
    (hempty : stake who first.positions = 0) :
    r.start ≤ l.lastSlot ∧ l.total = first.total ∧ stake who l.positions = 0 := by
  induction history with
  | initial => exact ⟨hs, rfl, hempty⟩
  | enter _ he ih =>
    unfold enroll at he
    split at he
    · rename_i hg
      exact False.elim (Nat.not_lt_of_ge (Nat.le_trans ih.1 hg.2.1) hg.2.2.1)
    · contradiction
  | @exit l next other slot p _ hx ih =>
    unfold withdraw at hx
    split at hx
    · rename_i hg
      cases hx
      have ht := Nat.le_trans ih.1 hg.2.1
      exact ⟨ht, (frozen_total _ _ _ _ ht).trans ih.2.1,
        Nat.eq_zero_of_le_zero (Nat.le_trans (clearing_cannot_increase_stake who other l.positions)
          (Nat.le_of_eq ih.2.2))⟩
    · contradiction
  | close _ hc ih =>
    unfold refund at hc
    split at hc
    · rename_i hg
      cases hc
      exact ⟨Nat.le_trans ih.1 hg.2.2.1, ih.2⟩
    · contradiction

/-- No other participants' actions can make an exited position payable again after the start. -/
theorem no_replay (r : Terms) (l next later : Ledger) (p : Payment) (who slot t : Nat)
    (hs : r.start ≤ slot) (h : withdraw r l who slot = some (next, p))
    (hist : History r next later) :
    later.total = l.total ∧ withdraw r later who t = none := by
  unfold withdraw at h
  split at h
  · cases h
    have hh := stays_out r _ later who hist hs (cleared_stake ..)
    exact ⟨hh.2.1.trans (frozen_total _ _ _ _ hs), by simp [withdraw, hh.2.2]⟩
  · contradiction

theorem closed_book_empty (r : Terms) (l : Ledger) (history : History r {} l)
    (h : l.closed = true) : l.positions = [] := by
  induction history with
  | initial => rfl
  | enter _ he _ =>
    unfold enroll at he
    split at he
    · rename_i hg
      cases he
      exact absurd (hg.1.symm.trans h) (by decide)
    · contradiction
  | exit _ hx _ =>
    unfold withdraw at hx
    split at hx
    · rename_i hg
      cases hx
      exact absurd (hg.1.symm.trans h) (by decide)
    · contradiction
  | close _ hc _ =>
    unfold refund at hc
    split at hc
    · rename_i hg
      cases hc
      exact hg.2.2.2.2
    · contradiction

/-- A reachable positive position can always exit in this or any later slot, however late. -/
theorem withdrawal_available (r : Terms) (l : Ledger) (who slot : Nat)
    (history : History r {} l) (hs : 0 < stake who l.positions) (ht : l.lastSlot ≤ slot) :
    withdraw r l who slot =
      some (afterExit r l who slot, ⟨who, stake who l.positions, earned r l who slot⟩) := by
  cases h : l.closed with
  | false => simp [withdraw, h, hs, ht]
  | true =>
    have he := closed_book_empty r l history h
    simp [he, stake] at hs

theorem closed_is_terminal (r : Terms) (l : Ledger) (who amount slot : Nat)
    (h : l.closed = true) :
    enroll r l who amount slot = none ∧ withdraw r l who slot = none ∧
    refund r l who slot = none := by
  simp [enroll, withdraw, refund, h]

/-- The payment fits one word whenever the full stake total plus prefunding fits one word. -/
theorem payment_fits_64 (r : Terms) (l : Ledger) (who slot : Nat)
    (h : l.total + r.budget < 2 ^ 64) :
    stake who l.positions + earned r l who slot < 2 ^ 64 := by
  have hs := principal_split who l.positions
  have hle : stake who l.positions ≤ l.total := by unfold Ledger.total; omega
  have hb : earned r l who slot ≤ r.budget := reward_le_budget _ _ _ _ _ _ hle
  omega

end PercFarm
