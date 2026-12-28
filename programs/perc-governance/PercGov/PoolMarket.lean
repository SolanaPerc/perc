import PercGov.Pool
import PercGov.Earned

/-!
# The two pools and the money behind them

`Pool.lean` is the arithmetic of one pool. This file puts the pools where the money is. A proposal has two vaults,
one for the governed coin and one for money, each split into a pass side and a fail side exactly as in
`Conditional.lean`. The pool of a side is an ordinary account in both vaults: account 0 for pass, account 1 for fail.
What a pool holds is that account's claims, so a trade is two moves of claims on one side and the settlement proofs
of `Conditional.lean` apply to pools as they do to people.

Proved here: a trade creates nothing, takes nothing out of a vault, leaves the other side alone, and changes the pool
by exactly the arithmetic of `Pool.lean`; and after the decision a pool's owners are paid out of the vault from the
side that happened, never more than the pool holds there.
-/
set_option autoImplicit false

namespace PercGov.PoolMarket

open PercGov.Conditional
open PercGov.Pool (Reserves outFor)

structure Market where
  base : Pair
  quote : Pair
deriving DecidableEq, Repr

/-- The account that is the pool of a side. -/
def poolOf : Side → Nat
  | .pass => 0
  | .fail => 1

def Market.reserves (m : Market) (s : Side) : Reserves :=
  { base := bal (m.base.side s) (poolOf s), quote := bal (m.quote.side s) (poolOf s) }

/-- Both vaults are good and carry the same decision. -/
structure Good (m : Market) : Prop where
  base : Conditional.Good m.base
  quote : Conditional.Good m.quote
  same : m.base.outcome = m.quote.outcome

/-- Trader `t` pays `x` money into the pool of side `s` and takes coin. -/
def Market.buy (m : Market) (s : Side) (t x : Nat) : Option Market :=
  match m.quote.step (.move s t (poolOf s) x) with
  | none => none
  | some q =>
    match m.base.step (.move s (poolOf s) t (outFor (m.reserves s).quote (m.reserves s).base x)) with
    | none => none
    | some b => some { base := b, quote := q }

/-- Trader `t` pays `x` coin into the pool of side `s` and takes money. -/
def Market.sell (m : Market) (s : Side) (t x : Nat) : Option Market :=
  match m.base.step (.move s t (poolOf s) x) with
  | none => none
  | some b =>
    match m.quote.step (.move s (poolOf s) t (outFor (m.reserves s).base (m.reserves s).quote x)) with
    | none => none
    | some q => some { base := b, quote := q }

theorem side_setSide (p : Pair) (s : Side) (l : List Nat) : (p.setSide s l).side s = l := by cases s <;> rfl

theorem side_setSide_other (p : Pair) (s o : Side) (l : List Nat) (ne : o ≠ s) : (p.setSide s l).side o = p.side o := by
  cases s <;> cases o <;> first | rfl | exact absurd rfl ne

theorem side_length (p : Pair) (g : Conditional.Good p) (s : Side) : (p.side s).length = p.pass.length := by
  cases s
  · rfl
  · exact g.same.symm

/-- What a move does, read as balances. -/
theorem move_reads (p q : Pair) (g : Conditional.Good p) (s : Side) (i j x : Nat)
    (h : p.step (.move s i j x) = some q) :
    q.outcome = p.outcome ∧ q.vault = p.vault ∧ bal (q.side s) i = bal (p.side s) i - x ∧
      bal (q.side s) j = bal (p.side s) j + x ∧ ∀ o, o ≠ s → q.side o = p.side o := by
  simp only [Pair.step] at h
  split at h
  · rename_i c; obtain ⟨_, hi, hj, ne, _⟩ := c
    injection h with h; subst h
    have li : i < (p.side s).length := by rw [side_length p g s]; exact hi
    have lj : j < (p.side s).length := by rw [side_length p g s]; exact hj
    refine ⟨by cases s <;> rfl, by cases s <;> rfl, ?_, ?_, fun o no => side_setSide_other p s o _ no⟩
    · rw [side_setSide, bal_put_other _ _ _ _ (Ne.symm ne), bal_put_same _ _ _ li]
    · rw [side_setSide, bal_put_same _ _ _ (by rw [put_length]; exact lj)]
  · cases h

/-- S1. A buy keeps both vaults good, takes nothing out of them, and changes the pool exactly as `Reserves.buy` says. -/
theorem buy_is_pool_math (m n : Market) (g : Good m) (s : Side) (t x : Nat) (h : m.buy s t x = some n) :
    Good n ∧ n.base.vault = m.base.vault ∧ n.quote.vault = m.quote.vault ∧
      n.reserves s = (m.reserves s).buy x := by
  unfold Market.buy at h
  split at h
  · cases h
  · rename_i q eq
    split at h
    · cases h
    · rename_i b eb
      injection h with h; subst h
      have rq := move_reads _ _ g.quote _ _ _ _ eq
      have rb := move_reads _ _ g.base _ _ _ _ eb
      refine ⟨⟨good_step _ _ _ g.base eb, good_step _ _ _ g.quote eq, by rw [rb.1, rq.1]; exact g.same⟩,
        rb.2.1, rq.2.1, ?_⟩
      show Reserves.mk _ _ = Reserves.mk _ _
      rw [rb.2.2.1, rq.2.2.2.1]; rfl

/-- S1. The same for a sell. -/
theorem sell_is_pool_math (m n : Market) (g : Good m) (s : Side) (t x : Nat) (h : m.sell s t x = some n) :
    Good n ∧ n.base.vault = m.base.vault ∧ n.quote.vault = m.quote.vault ∧
      n.reserves s = (m.reserves s).sell x := by
  unfold Market.sell at h
  split at h
  · cases h
  · rename_i b eb
    split at h
    · cases h
    · rename_i q eq
      injection h with h; subst h
      have rq := move_reads _ _ g.quote _ _ _ _ eq
      have rb := move_reads _ _ g.base _ _ _ _ eb
      refine ⟨⟨good_step _ _ _ g.base eb, good_step _ _ _ g.quote eq, by rw [rb.1, rq.1]; exact g.same⟩,
        rb.2.1, rq.2.1, ?_⟩
      show Reserves.mk _ _ = Reserves.mk _ _
      rw [rb.2.2.2.1, rq.2.2.1]; rfl

/-- S2. A trade on one side changes nothing on the other: its pool, and everybody's claims there, stay as they were. -/
theorem buy_leaves_other_side (m n : Market) (g : Good m) (s o : Side) (t x : Nat) (ne : o ≠ s)
    (h : m.buy s t x = some n) : n.base.side o = m.base.side o ∧ n.quote.side o = m.quote.side o := by
  unfold Market.buy at h
  split at h
  · cases h
  · rename_i q eq
    split at h
    · cases h
    · rename_i b eb
      injection h with h; subst h
      exact ⟨(move_reads _ _ g.base _ _ _ _ eb).2.2.2.2 o ne, (move_reads _ _ g.quote _ _ _ _ eq).2.2.2.2 o ne⟩

/-- The decision is written into both vaults, or into neither. -/
def Market.settle (m : Market) (o : Nat) : Option Market :=
  match m.base.settle o, m.quote.settle o with
  | some b, some q => some { base := b, quote := q }
  | _, _ => none

/-- S3. The decision keeps the market good, moves no money and changes no claim, in either vault. -/
theorem settle_good (m n : Market) (o : Nat) (g : Good m) (h : m.settle o = some n) :
    Good n ∧ n.base.outcome = o ∧ n.base.vault = m.base.vault ∧ n.quote.vault = m.quote.vault ∧
      n.reserves = m.reserves := by
  unfold Market.settle at h
  split at h
  · rename_i b q eb eq
    injection h with h; subst h
    have sb := good_settle _ _ _ g.base eb
    have sq := good_settle _ _ _ g.quote eq
    refine ⟨⟨sb.1, sq.1, by rw [sb.2.1, sq.2.1]⟩, sb.2.1, sb.2.2.1, sq.2.2.1, ?_⟩
    funext s
    cases s <;> simp [Market.reserves, Pair.side, sb.2.2.2.1, sb.2.2.2.2, sq.2.2.2.1, sq.2.2.2.2]
  · cases h

/-- After the decision, `out` is paid from the vault against account `i`'s claim on the side that happened. This is
how a pool pays an owner who hands in shares: `i` is the pool. -/
def payFrom (p : Pair) (i out : Nat) : Option Pair :=
  if p.outcome = PASSED ∧ i < p.pass.length ∧ out ≤ bal p.pass i then
    some { p with vault := p.vault - out, pass := put p.pass i (bal p.pass i - out) }
  else if p.outcome = FAILED ∧ i < p.fail.length ∧ out ≤ bal p.fail i then
    some { p with vault := p.vault - out, fail := put p.fail i (bal p.fail i - out) }
  else none

/-- S4. Paying a pool's owner keeps the vault good: exactly `out` leaves, the pool's claim falls by `out`, and nobody
else's claim changes. Nothing is paid before the decision, and nothing from the side that did not happen. -/
theorem pay_good (p q : Pair) (i out : Nat) (g : Conditional.Good p) (h : payFrom p i out = some q) :
    Conditional.Good q ∧ q.vault + out = p.vault ∧ p.outcome ≠ OPEN ∧ out ≤ p.payout p.outcome i ∧
      q.payout q.outcome i + out = p.payout p.outcome i := by
  unfold payFrom at h
  have ne : ¬ FAILED = PASSED := by simp [FAILED, PASSED]
  split at h
  · rename_i c; obtain ⟨o, hi, has⟩ := c
    injection h with h; subst h
    have t := total_put p.pass i (bal p.pass i - out) hi
    have v := g.pass (by simp [o, PASSED, FAILED])
    have le := bal_le_total p.pass i
    refine ⟨⟨by simp [put_length, g.same], g.known, fun _ => by show total (put _ _ _) = p.vault - out; omega,
      fun np => absurd o np⟩, by show p.vault - out + out = p.vault; omega, by simp [o, PASSED, OPEN], ?_, ?_⟩
    · simp only [Pair.payout, Pair.paidSide, o, ite_true]; exact has
    · show bal (Pair.paidSide _ _) i + out = bal (Pair.paidSide _ _) i
      simp only [Pair.paidSide, o, ite_true]
      rw [bal_put_same _ _ _ hi]; omega
  · split at h
    · rename_i c; obtain ⟨o, hi, has⟩ := c
      injection h with h; subst h
      have t := total_put p.fail i (bal p.fail i - out) hi
      have v := g.fail (by simp [o, PASSED, FAILED])
      have le := bal_le_total p.fail i
      refine ⟨⟨by simp [put_length, g.same], g.known, fun nf => absurd o nf,
        fun _ => by show total (put _ _ _) = p.vault - out; omega⟩, by show p.vault - out + out = p.vault; omega,
        by simp [o, FAILED, OPEN], ?_, ?_⟩
      · simp only [Pair.payout, Pair.paidSide, o, ne, ite_false]; exact has
      · show bal (Pair.paidSide _ _) i + out = bal (Pair.paidSide _ _) i
        simp only [Pair.paidSide, o, ne, ite_false]
        rw [bal_put_same _ _ _ hi]; omega
    · cases h

/-- S5. While the proposal is open no pool pays anybody: liquidity cannot leave through the vault either. -/
theorem no_pay_while_open (p : Pair) (i out : Nat) (isOpen : p.outcome = OPEN) : payFrom p i out = none := by
  simp [payFrom, isOpen, OPEN, PASSED, FAILED]

/-! ### A buy with a fee that nobody gets -/

/-- The account the fees go to. Nobody owns it and no step of a market moves anything out of it: account 2, beside
the two pools. -/
def BURN : Nat := 2

/-- What a move does to everybody who is not part of it: nothing. And the two ends of a move are two accounts. -/
theorem move_others (p q : Pair) (s : Side) (i j x : Nat) (h : p.step (.move s i j x) = some q) :
    i ≠ j ∧ ∀ k, k ≠ i → k ≠ j → bal (q.side s) k = bal (p.side s) k := by
  simp only [Pair.step] at h
  split at h
  · rename_i c; obtain ⟨_, _, _, ne, _⟩ := c
    injection h with h; subst h
    refine ⟨ne, fun k ki kj => ?_⟩
    rw [side_setSide, bal_put_other _ _ _ _ (Ne.symm kj), bal_put_other _ _ _ _ (Ne.symm ki)]
  · cases h

/-- Trader `t` buys on side `s` with `x` money, of which the fee goes to `BURN` and the rest into the pool. -/
def Market.buyFee (m : Market) (s : Side) (t x bps : Nat) : Option Market :=
  match m.quote.step (.move s t BURN (PercGov.fee x bps)) with
  | none => none
  | some q => ({ m with quote := q } : Market).buy s t (x - PercGov.fee x bps)

theorem pool_ne_burn (s : Side) : poolOf s ≠ BURN := by cases s <;> decide

/-- A buyer is not the pool, and a buy changes nobody's money claim but the buyer's and the pool's. -/
theorem buy_others (m n : Market) (s : Side) (t x : Nat) (h : m.buy s t x = some n) :
    t ≠ poolOf s ∧ ∀ k, k ≠ t → k ≠ poolOf s → bal (n.quote.side s) k = bal (m.quote.side s) k := by
  unfold Market.buy at h
  split at h
  · cases h
  · rename_i q eq
    split at h
    · cases h
    · injection h with h; subst h
      exact move_others _ _ _ _ _ _ eq

/-- S6. A buy with a fee keeps both vaults good and takes nothing out of them; the pool changes as a buy of what is
left after the fee; and exactly the fee is added to what `BURN` holds on that side. The fee is still in the vault,
as a claim of an account that nothing pays. -/
theorem buyFee_burns (m n : Market) (g : Good m) (s : Side) (t x bps : Nat) (h : m.buyFee s t x bps = some n) :
    Good n ∧ n.base.vault = m.base.vault ∧ n.quote.vault = m.quote.vault ∧
      n.reserves s = (m.reserves s).buy (x - PercGov.fee x bps) ∧
      bal (n.quote.side s) BURN = bal (m.quote.side s) BURN + PercGov.fee x bps := by
  unfold Market.buyFee at h
  split at h
  · cases h
  · rename_i q eq
    have rq := move_reads _ _ g.quote _ _ _ _ eq
    have oq := move_others _ _ _ _ _ _ eq
    have g' : Good ({ m with quote := q } : Market) :=
      ⟨g.base, good_step _ _ _ g.quote eq, by show m.base.outcome = q.outcome; rw [rq.1]; exact g.same⟩
    have bo := buy_others _ _ _ _ _ h
    have res : ({ m with quote := q } : Market).reserves s = m.reserves s := by
      show Reserves.mk _ _ = Reserves.mk _ _
      rw [oq.2 (poolOf s) (Ne.symm bo.1) (pool_ne_burn s)]
    have b := buy_is_pool_math _ _ g' s t _ h
    refine ⟨b.1, b.2.1, by rw [b.2.2.1]; exact rq.2.1, by rw [b.2.2.2, res], ?_⟩
    rw [bo.2 BURN (Ne.symm oq.1) (Ne.symm (pool_ne_burn s))]
    exact rq.2.2.2.1

end PercGov.PoolMarket
