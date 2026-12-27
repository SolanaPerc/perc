import PercGov.Promises

/-!
# The two conditional markets of a proposal, and their settlement

Money goes into one vault. Whoever puts in `x` gets `x` on the pass side and `x` on the fail side: a claim on `x`
if the proposal passes, and a claim on `x` if it fails. One of the two will be worth `x`, the other nothing.

Each side is the money of one market. A trade on a side moves that side's claims from the loser to the winner of the
trade, and never touches the other side or the vault. When governance has decided, the side that happened is paid
from the vault, one for one. The other side is void: whatever was won or lost there, nobody is paid or charged for it.

This file is the money of the two markets, not their order matching. What a trade moves is given; how its price is
found is the market's own business (`ConditionalMark.lean` says what the governance reading takes of it).
-/
set_option autoImplicit false

namespace PercGov.Conditional

/-- All claims of one side together. -/
def total : List Nat → Nat
  | [] => 0
  | x :: xs => x + total xs

/-- The claim of account `i`. An account that does not exist holds nothing. -/
def bal : List Nat → Nat → Nat
  | [], _ => 0
  | x :: _, 0 => x
  | _ :: xs, i + 1 => bal xs i

/-- Account `i` now holds `v`. -/
def put : List Nat → Nat → Nat → List Nat
  | [], _, _ => []
  | _ :: xs, 0, v => v :: xs
  | x :: xs, i + 1, v => x :: put xs i v

theorem put_length (l : List Nat) (i v : Nat) : (put l i v).length = l.length := by
  induction l generalizing i with
  | nil => rfl
  | cons x xs ih => cases i <;> simp [put, ih]

theorem total_put (l : List Nat) (i v : Nat) (h : i < l.length) : total (put l i v) + bal l i = total l + v := by
  induction l generalizing i with
  | nil => cases h
  | cons x xs ih =>
    cases i with
    | zero => simp [put, total, bal]; omega
    | succ i =>
      have := ih i (Nat.lt_of_succ_lt_succ h)
      simp [put, total, bal]; omega

theorem bal_put_same (l : List Nat) (i v : Nat) (h : i < l.length) : bal (put l i v) i = v := by
  induction l generalizing i with
  | nil => cases h
  | cons x xs ih =>
    cases i with
    | zero => rfl
    | succ i => exact ih i (Nat.lt_of_succ_lt_succ h)

theorem bal_put_other (l : List Nat) (i j v : Nat) (h : i ≠ j) : bal (put l i v) j = bal l j := by
  induction l generalizing i j with
  | nil => rfl
  | cons x xs ih =>
    cases i with
    | zero => cases j with
      | zero => exact absurd rfl h
      | succ j => rfl
    | succ i => cases j with
      | zero => rfl
      | succ j => exact ih i j (fun e => h (congrArg Nat.succ e))

theorem bal_le_total (l : List Nat) (i : Nat) : bal l i ≤ total l := by
  induction l generalizing i with
  | nil => simp [bal, total]
  | cons x xs ih =>
    cases i with
    | zero => simp [bal, total]
    | succ i => have := ih i; simp [bal, total]; omega

theorem total_new (l : List Nat) : total (l ++ [0]) = total l := by
  induction l with
  | nil => rfl
  | cons x xs ih => simp [total, ih]

theorem total_empty (l : List Nat) (h : ∀ i, bal l i = 0) : total l = 0 := by
  induction l with
  | nil => rfl
  | cons x xs ih =>
    have a : x = 0 := h 0
    have b := ih (fun i => h (i + 1))
    simp [total, a, b]

inductive Side where
  | pass
  | fail
deriving DecidableEq, Repr

/-- The vault and the two sides. `outcome` is 0 while the proposal is open, then `PASSED` or `FAILED`. -/
structure Pair where
  vault : Nat
  pass : List Nat
  fail : List Nat
  outcome : Nat
deriving DecidableEq, Repr

def Pair.start : Pair := { vault := 0, pass := [], fail := [], outcome := OPEN }

def Pair.side (p : Pair) : Side → List Nat
  | .pass => p.pass
  | .fail => p.fail

def Pair.setSide (p : Pair) (s : Side) (l : List Nat) : Pair :=
  match s with
  | .pass => { p with pass := l }
  | .fail => { p with fail := l }

/-- The side that is paid if the outcome is `o`. -/
def Pair.paidSide (p : Pair) (o : Nat) : List Nat := if o = PASSED then p.pass else p.fail

/-- What account `i` gets from the vault if the outcome is `o`. -/
def Pair.payout (p : Pair) (o i : Nat) : Nat := bal (p.paidSide o) i

inductive Step where
  /-- A new account, with nothing. -/
  | join
  /-- Account `i` puts `x` into the vault and gets `x` on each side. -/
  | split (i x : Nat)
  /-- Account `i` gives back `x` of each side and takes `x` out of the vault. -/
  | merge (i x : Nat)
  /-- A trade on side `s` is settled: `i` pays `j` the amount `x` in claims of that side. -/
  | move (s : Side) (i j x : Nat)
  /-- After the decision: account `i` is paid its claim on the side that happened. -/
  | redeem (i : Nat)
deriving Repr

/-- `none`: the step is refused. -/
def Pair.step (p : Pair) : Step → Option Pair
  | .join =>
    if p.outcome = OPEN then some { p with pass := p.pass ++ [0], fail := p.fail ++ [0] } else none
  | .split i x =>
    if p.outcome = OPEN ∧ i < p.pass.length then
      some { p with vault := p.vault + x, pass := put p.pass i (bal p.pass i + x), fail := put p.fail i (bal p.fail i + x) }
    else none
  | .merge i x =>
    if p.outcome = OPEN ∧ i < p.pass.length ∧ x ≤ bal p.pass i ∧ x ≤ bal p.fail i then
      some { p with vault := p.vault - x, pass := put p.pass i (bal p.pass i - x), fail := put p.fail i (bal p.fail i - x) }
    else none
  | .move s i j x =>
    if p.outcome = OPEN ∧ i < p.pass.length ∧ j < p.pass.length ∧ i ≠ j ∧ x ≤ bal (p.side s) i then
      some (p.setSide s (put (put (p.side s) i (bal (p.side s) i - x)) j (bal (p.side s) j + x)))
    else none
  | .redeem i =>
    if p.outcome ≠ OPEN ∧ i < p.pass.length then
      some { p with vault := p.vault - p.payout p.outcome i, pass := put p.pass i 0, fail := put p.fail i 0 }
    else none

/-- The decision is written into the pair, once. -/
def Pair.settle (p : Pair) (o : Nat) : Option Pair :=
  if p.outcome = OPEN ∧ (o = PASSED ∨ o = FAILED) then some { p with outcome := o } else none

/-- What holds of a pair at all times. While it is open, each side adds up to the vault. After the decision the side
that happened does. -/
structure Good (p : Pair) : Prop where
  same : p.pass.length = p.fail.length
  known : p.outcome = OPEN ∨ p.outcome = PASSED ∨ p.outcome = FAILED
  pass : p.outcome ≠ FAILED → total p.pass = p.vault
  fail : p.outcome ≠ PASSED → total p.fail = p.vault

theorem good_start : Good Pair.start := ⟨rfl, .inl rfl, fun _ => rfl, fun _ => rfl⟩

/-- A trade on one side is zero-sum on that side. -/
theorem move_total (l : List Nat) (i j x : Nat) (hi : i < l.length) (hj : j < l.length) (ne : i ≠ j)
    (has : x ≤ bal l i) : total (put (put l i (bal l i - x)) j (bal l j + x)) = total l := by
  have a := total_put l i (bal l i - x) hi
  have b := total_put (put l i (bal l i - x)) j (bal l j + x) (by rw [put_length]; exact hj)
  rw [bal_put_other l i j _ ne] at b
  omega

/-- C1. Whatever anybody does, the pair stays good: no step makes a claim that the vault does not hold. -/
theorem good_step (p q : Pair) (s : Step) (g : Good p) (h : p.step s = some q) : Good q := by
  obtain ⟨same, known, gp, gf⟩ := g
  cases s with
  | join =>
    simp only [Pair.step] at h
    split at h
    · rename_i o; injection h with h; subst h
      exact ⟨by simp [same], known, fun _ => by simp [total_new, gp (by simp [o, OPEN, FAILED])],
        fun _ => by simp [total_new, gf (by simp [o, OPEN, PASSED])]⟩
    · cases h
  | split i x =>
    simp only [Pair.step] at h
    split at h
    · rename_i c; obtain ⟨o, hi⟩ := c; injection h with h; subst h
      have a := total_put p.pass i (bal p.pass i + x) hi
      have b := total_put p.fail i (bal p.fail i + x) (same ▸ hi)
      have := gp (by simp [o, OPEN, FAILED]); have := gf (by simp [o, OPEN, PASSED])
      exact ⟨by simp [put_length, same], known, fun _ => by show total (put _ _ _) = p.vault + x; omega,
        fun _ => by show total (put _ _ _) = p.vault + x; omega⟩
    · cases h
  | merge i x =>
    simp only [Pair.step] at h
    split at h
    · rename_i c; obtain ⟨o, hi, xp, xf⟩ := c; injection h with h; subst h
      have a := total_put p.pass i (bal p.pass i - x) hi
      have b := total_put p.fail i (bal p.fail i - x) (same ▸ hi)
      have := gp (by simp [o, OPEN, FAILED]); have := gf (by simp [o, OPEN, PASSED])
      have := bal_le_total p.pass i; have := bal_le_total p.fail i
      exact ⟨by simp [put_length, same], known, fun _ => by show total (put _ _ _) = p.vault - x; omega,
        fun _ => by show total (put _ _ _) = p.vault - x; omega⟩
    · cases h
  | move s i j x =>
    simp only [Pair.step] at h
    split at h
    · rename_i c; obtain ⟨o, hi, hj, ne, has⟩ := c; injection h with h; subst h
      have := gp (by simp [o, OPEN, FAILED]); have := gf (by simp [o, OPEN, PASSED])
      cases s with
      | pass =>
        exact ⟨by simp [Pair.setSide, Pair.side, put_length, same], known,
          fun _ => by simp only [Pair.setSide, Pair.side]; rw [move_total _ _ _ _ hi hj ne has]; assumption,
          fun _ => by simp only [Pair.setSide]; assumption⟩
      | fail =>
        exact ⟨by simp [Pair.setSide, Pair.side, put_length, same], known,
          fun _ => by simp only [Pair.setSide]; assumption,
          fun _ => by simp only [Pair.setSide, Pair.side]; rw [move_total p.fail _ _ _ (same ▸ hi) (same ▸ hj) ne has]; assumption⟩
    · cases h
  | redeem i =>
    simp only [Pair.step] at h
    split at h
    · rename_i c; obtain ⟨o, hi⟩ := c; injection h with h; subst h
      have a := total_put p.pass i 0 hi
      have b := total_put p.fail i 0 (same ▸ hi)
      refine ⟨by simp [put_length, same], known, fun nf => ?_, fun np => ?_⟩
      · have won : p.outcome = PASSED := by rcases known with k | k | k <;> simp_all
        have := gp nf
        show total (put _ _ _) = p.vault - p.payout p.outcome i
        simp only [Pair.payout, Pair.paidSide, won, ite_true]; omega
      · have lost : p.outcome = FAILED := by rcases known with k | k | k <;> simp_all
        have := gf np
        show total (put _ _ _) = p.vault - p.payout p.outcome i
        simp only [Pair.payout, Pair.paidSide, lost]
        have : ¬ FAILED = PASSED := by simp [FAILED, PASSED]
        simp only [this, ite_false]; omega
    · cases h

/-- C2. The decision keeps the pair good, and changes no claim and no money. -/
theorem good_settle (p q : Pair) (o : Nat) (g : Good p) (h : p.settle o = some q) :
    Good q ∧ q.outcome = o ∧ q.vault = p.vault ∧ q.pass = p.pass ∧ q.fail = p.fail := by
  unfold Pair.settle at h
  split at h
  · rename_i c; obtain ⟨op, oc⟩ := c; injection h with h; subst h
    refine ⟨⟨g.same, .inr oc, fun _ => g.pass (by simp [op, OPEN, FAILED]), fun _ => g.fail (by simp [op, OPEN, PASSED])⟩,
      rfl, rfl, rfl, rfl⟩
  · cases h

/-- C3. The decision is written once, and only as "passed" or "failed". -/
theorem settle_once (p q : Pair) (o later : Nat) (h : p.settle o = some q) : q.settle later = none := by
  unfold Pair.settle at h
  split at h
  · rename_i c; injection h with h; subst h
    unfold Pair.settle
    rcases c.2 with e | e <;> simp [e, PASSED, FAILED, OPEN]
  · cases h

/-- C4. Nobody's money is stuck: after the decision every account is paid its whole claim on the side that happened,
and the vault holds it. -/
theorem redeem_works (p : Pair) (i : Nat) (g : Good p) (decided : p.outcome ≠ OPEN) (hi : i < p.pass.length) :
    ∃ q, p.step (.redeem i) = some q ∧ q.vault + p.payout p.outcome i = p.vault ∧ q.payout q.outcome i = 0 := by
  refine ⟨{ p with vault := p.vault - p.payout p.outcome i, pass := put p.pass i 0, fail := put p.fail i 0 },
    by simp [Pair.step, decided, hi], ?_, ?_⟩
  · show p.vault - p.payout p.outcome i + p.payout p.outcome i = p.vault
    have : p.payout p.outcome i ≤ p.vault := by
      unfold Pair.payout Pair.paidSide
      rcases g.known with k | k | k
      · exact absurd k decided
      · simp only [k, ite_true]; have := g.pass (by simp [k, PASSED, FAILED]); have := bal_le_total p.pass i; omega
      · have ne : ¬ FAILED = PASSED := by simp [FAILED, PASSED]
        simp only [k, ne, ite_false]; have := g.fail (by simp [k, PASSED, FAILED]); have := bal_le_total p.fail i; omega
    omega
  · show bal (Pair.paidSide _ _) i = 0
    unfold Pair.paidSide; split
    · exact bal_put_same _ _ _ hi
    · exact bal_put_same _ _ _ (g.same ▸ hi)

/-- C5. When everybody has been paid, the vault is empty: it never held more than the claims. -/
theorem paid_out_is_empty (p : Pair) (g : Good p) (decided : p.outcome ≠ OPEN)
    (all : ∀ i, p.payout p.outcome i = 0) : p.vault = 0 := by
  unfold Pair.payout Pair.paidSide at all
  rcases g.known with k | k | k
  · exact absurd k decided
  · simp only [k, ite_true] at all
    rw [← g.pass (by simp [k, PASSED, FAILED])]; exact total_empty _ all
  · have ne : ¬ FAILED = PASSED := by simp [FAILED, PASSED]
    simp only [k, ne, ite_false] at all
    rw [← g.fail (by simp [k, PASSED, FAILED])]; exact total_empty _ all

/-- C6. The side that did not happen is void: a trade there changes nobody's payout. -/
theorem other_side_is_void (p q : Pair) (i j x o k : Nat) (s : Side)
    (other : (o = PASSED ∧ s = .fail) ∨ (o ≠ PASSED ∧ s = .pass))
    (h : p.step (.move s i j x) = some q) : q.payout o k = p.payout o k := by
  simp only [Pair.step] at h
  split at h
  · injection h with h; subst h
    rcases other with ⟨a, b⟩ | ⟨a, b⟩ <;> subst b <;> simp [Pair.payout, Pair.paidSide, Pair.setSide, a]
  · cases h

/-- C7. A trade moves claims only between its two accounts, on its own side. -/
theorem move_touches_two (p q : Pair) (i j x o k : Nat) (s : Side) (ni : k ≠ i) (nj : k ≠ j)
    (h : p.step (.move s i j x) = some q) : q.payout o k = p.payout o k := by
  simp only [Pair.step] at h
  split at h
  · injection h with h; subst h
    cases s <;> simp only [Pair.payout, Pair.paidSide, Pair.setSide, Pair.side] <;> split <;>
      first
        | rfl
        | (rw [bal_put_other _ _ _ _ (Ne.symm nj), bal_put_other _ _ _ _ (Ne.symm ni)])
  · cases h

/-- C8. Whoever holds `x` on both sides can take `x` out again while the proposal is open: a whole set is money. -/
theorem whole_set_is_money (p : Pair) (i x : Nat) (g : Good p) (isOpen : p.outcome = OPEN) (hi : i < p.pass.length)
    (hp : x ≤ bal p.pass i) (hf : x ≤ bal p.fail i) :
    ∃ q, p.step (.merge i x) = some q ∧ q.vault + x = p.vault := by
  refine ⟨{ p with vault := p.vault - x, pass := put p.pass i (bal p.pass i - x), fail := put p.fail i (bal p.fail i - x) },
    by simp [Pair.step, isOpen, hi, hp, hf], ?_⟩
  show p.vault - x + x = p.vault
  have := g.pass (by simp [isOpen, OPEN, FAILED]); have := bal_le_total p.pass i
  omega

/-- C9. Putting money in costs nothing and wins nothing: `x` in, then `x` out, is where it started. -/
theorem split_then_merge (p q : Pair) (i x : Nat) (g : Good p) (h : p.step (.split i x) = some q) :
    ∃ r, q.step (.merge i x) = some r ∧ r.vault = p.vault ∧ r.payout PASSED i = p.payout PASSED i ∧
      r.payout FAILED i = p.payout FAILED i := by
  simp only [Pair.step] at h
  split at h
  · rename_i c; obtain ⟨o, hi⟩ := c; injection h with h; subst h
    have hf : i < p.fail.length := g.same ▸ hi
    · have a := bal_put_same p.pass i (bal p.pass i + x) hi
      have b := bal_put_same p.fail i (bal p.fail i + x) hf
      refine ⟨Pair.mk (p.vault + x - x) (put (put p.pass i (bal p.pass i + x)) i (bal p.pass i + x - x))
          (put (put p.fail i (bal p.fail i + x)) i (bal p.fail i + x - x)) p.outcome,
        by simp [Pair.step, o, hi, put_length, a, b], by show p.vault + x - x = p.vault; omega, ?_, ?_⟩
      · show bal (Pair.paidSide _ _) i = bal (Pair.paidSide _ _) i
        simp only [Pair.paidSide, ite_true]
        rw [bal_put_same _ _ _ (by rw [put_length]; exact hi)]; omega
      · have ne : ¬ FAILED = PASSED := by simp [FAILED, PASSED]
        show bal (Pair.paidSide _ _) i = bal (Pair.paidSide _ _) i
        simp only [Pair.paidSide, ne, ite_false]
        rw [bal_put_same _ _ _ (by rw [put_length]; exact hf)]; omega
  · cases h

end PercGov.Conditional
