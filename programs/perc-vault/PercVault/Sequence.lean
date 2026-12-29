import PercVault.Shares
/-!
# Shared vault: any sequence of deposits and withdrawals

`Shares.lean` states each rule for one step. Here the same rules are run over any list of deposits and
withdrawals, by anyone, in any order, and the two properties that matter to a holder who does nothing are proved
for the whole list: the coins behind each share never fall, and the vault always holds what its accounting says.

Model only. The vault that is open on Solana runs the engine author's program, which was not derived from these
rules, and its value also changes from outside (trading results of the pool), which this model does not contain.
Bootstrap is not modelled either: with no shares, `mint` gives none, so the first deposit's rule is unspecified.
-/
namespace PercVault

/-- A vault: `v` coins behind `s` shares. -/
structure Vault where
  v : Nat
  s : Nat
deriving DecidableEq, Repr

inductive Op
  | deposit (coins : Nat)
  | withdraw (shares : Nat)
deriving DecidableEq, Repr

/-- One step. Burning more shares than exist is refused. -/
def Vault.step (x : Vault) : Op → Option Vault
  | .deposit a => some ⟨x.v + a, x.s + mint a x.s x.v⟩
  | .withdraw b => if b ≤ x.s then some ⟨x.v - payout b x.s x.v, x.s - b⟩ else none

/-- A list of steps; refused as a whole if any step is. -/
def Vault.run (x : Vault) : List Op → Option Vault
  | [] => some x
  | op :: rest => match x.step op with
    | none => none
    | some y => y.run rest

/-- One step never lowers the coins behind each share: `x.v / x.s ≤ y.v / y.s`, cross-multiplied. -/
theorem step_keeps_share_value (x y : Vault) (op : Op) (h : x.step op = some y) : x.v * y.s ≤ y.v * x.s := by
  cases op with
  | deposit a =>
    simp only [Vault.step, Option.some.injEq] at h; subst h
    exact deposit_keeps_share_value a x.s x.v
  | withdraw b =>
    simp only [Vault.step] at h
    split at h
    · rename_i hb
      simp only [Option.some.injEq] at h; subst h
      exact withdrawal_keeps_share_value b x.s x.v hb
    · cases h

/-- A vault without shares never gets any by these rules. -/
theorem no_shares_stays (x y : Vault) (ops : List Op) (h0 : x.s = 0) (h : x.run ops = some y) : y.s = 0 := by
  induction ops generalizing x with
  | nil => simp only [Vault.run, Option.some.injEq] at h; subst h; exact h0
  | cons op rest ih =>
    simp only [Vault.run] at h
    split at h
    · cases h
    · rename_i m hm
      apply ih m _ h
      cases op with
      | deposit a =>
        simp only [Vault.step, Option.some.injEq] at hm; subst hm
        show x.s + mint a x.s x.v = 0
        unfold mint; rw [h0]; simp
      | withdraw b =>
        simp only [Vault.step] at hm
        split at hm
        · simp only [Option.some.injEq] at hm; subst hm; show x.s - b = 0; omega
        · cases hm

/-- **Over any sequence, the coins behind each share never fall.** Whatever deposits and withdrawals happen, in
    any order, by anyone: `x.v / x.s ≤ y.v / y.s`. A holder who does nothing is never diluted by others acting. -/
theorem sequence_keeps_share_value (x y : Vault) (ops : List Op) (h : x.run ops = some y) :
    x.v * y.s ≤ y.v * x.s := by
  induction ops generalizing x with
  | nil => simp only [Vault.run, Option.some.injEq] at h; subst h; exact Nat.le_refl _
  | cons op rest ih =>
    simp only [Vault.run] at h
    split at h
    · cases h
    · rename_i m hm
      have step := step_keeps_share_value x m op hm
      have tail := ih m h
      rcases Nat.eq_zero_or_pos m.s with hz | hpos
      · rw [no_shares_stays m y rest hz h]; simp
      · have h1 : x.v * m.s * y.s ≤ m.v * x.s * y.s := Nat.mul_le_mul_right _ step
        have h2 : m.v * y.s * x.s ≤ y.v * m.s * x.s := Nat.mul_le_mul_right _ tail
        have e1 : x.v * y.s * m.s = x.v * m.s * y.s := by ac_rfl
        have e2 : m.v * x.s * y.s = m.v * y.s * x.s := by ac_rfl
        have e3 : y.v * m.s * x.s = y.v * x.s * m.s := by ac_rfl
        exact Nat.le_of_mul_le_mul_right (by omega) hpos

/-- **A holder who waits is paid at least as much.** Burning `b` shares after any sequence of other people's
    deposits and withdrawals pays, cross-multiplied by the share counts, at least what burning them before would
    have: `b * x.v / x.s ≤ b * y.v / y.s` up to rounding. -/
theorem waiting_costs_nothing (x y : Vault) (ops : List Op) (b : Nat) (h : x.run ops = some y) :
    b * x.v * y.s ≤ b * y.v * x.s := by
  have := Nat.mul_le_mul_left b (sequence_keeps_share_value x y ops h)
  rw [← Nat.mul_assoc, ← Nat.mul_assoc] at this
  exact this

end PercVault
