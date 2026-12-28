import PercGov.Conditional

/-!
# A pool for each side of a proposal

`ConditionalMark.lean` lets two signers name the price of a fill, and no money moves with it. One person with two
wallets can therefore name any price for nothing. This file is the replacement: each side of a proposal has a pool
that holds claims of that side in two kinds, the coin being governed (`base`) and money (`quote`). Nobody names a
price. The price is `quote / base` of what the pool holds, and it moves only when somebody pays into the pool.

Four rules, each proved below:

* the pool keeps `base * quote` from falling, so a price can only be bought, and the pool is never emptied;
* the price governance reads in a slot is the price the pool had BEFORE anything happened in that slot, so money that
  comes and goes inside one slot (a flash loan) moves the reading by nothing;
* while the proposal is open nobody takes liquidity out, so the depth a reading was promised stays;
* shares are paid pro rata, rounded against whoever is acting, so adding and removing take nothing from the others.

What this file does NOT prove: that pushing a price loses money. `price_needs_money` says how much money has to sit
in the pool for a price to be read; whether the pusher gets it back depends on what the others do and on how the
proposal settles. `docs/perc-governance-pools.md` works that out in numbers.
-/
set_option autoImplicit false

namespace PercGov.Pool

open PercGov.Conditional (total bal put put_length total_put bal_le_total)

/-- Prices carry six decimals. -/
def SCALE : Nat := 1000000

/-- What one pool holds: claims on the governed coin and claims on money, both of the pool's own side. -/
structure Reserves where
  base : Nat
  quote : Nat
deriving DecidableEq, Repr

def Reserves.k (r : Reserves) : Nat := r.base * r.quote

/-- Money per coin, six decimals. An empty pool has price 0. -/
def Reserves.price (r : Reserves) : Nat := r.quote * SCALE / r.base

/-- What the pool gives for `x` paid in, rounded down: the pool keeps the remainder. -/
def outFor (inRes outRes x : Nat) : Nat := outRes * x / (inRes + x)

/-- Pay `x` money, take coin. -/
def Reserves.buy (r : Reserves) (x : Nat) : Reserves :=
  { base := r.base - outFor r.quote r.base x, quote := r.quote + x }

/-- Pay `x` coin, take money. -/
def Reserves.sell (r : Reserves) (x : Nat) : Reserves :=
  { base := r.base + x, quote := r.quote - outFor r.base r.quote x }

theorem out_mul (a b x : Nat) : outFor a b x * (a + x) ≤ b * x := Nat.div_mul_le_self _ _

theorem out_le (a b x : Nat) : outFor a b x ≤ b := by
  unfold outFor
  apply Nat.div_le_of_le_mul
  rw [Nat.mul_comm b x]
  exact Nat.mul_le_mul_right b (Nat.le_add_left x a)

/-- P1. A trade never takes the last unit: a pool that holds both kinds keeps both. -/
theorem out_lt (a b x : Nat) (ha : 0 < a) (hb : 0 < b) : outFor a b x < b := by
  unfold outFor
  apply Nat.div_lt_of_lt_mul
  have e : (a + x) * b = a * b + b * x := by rw [Nat.add_mul, Nat.mul_comm x b]
  have := Nat.mul_pos ha hb
  omega

private theorem k_grows (a b x o : Nat) (h : o * (a + x) ≤ b * x) : b * a ≤ (b - o) * (a + x) := by
  rw [Nat.sub_mul, Nat.mul_add]
  have : o * (a + x) ≤ b * a + b * x := Nat.le_trans h (Nat.le_add_left _ _)
  omega

/-- P2. Buying never lowers `base * quote`. -/
theorem k_buy (r : Reserves) (x : Nat) : r.k ≤ (r.buy x).k :=
  k_grows r.quote r.base x _ (out_mul _ _ _)

/-- P2. Selling never lowers `base * quote`. -/
theorem k_sell (r : Reserves) (x : Nat) : r.k ≤ (r.sell x).k := by
  have := k_grows r.base r.quote x _ (out_mul _ _ _)
  unfold Reserves.k Reserves.sell
  simp only
  rw [Nat.mul_comm r.base r.quote, Nat.mul_comm (r.base + x)]
  exact this

/-- P3. For a price `P` to be read, this much money has to be IN the pool: `quote² ≥ P * k / SCALE`. With `k` the depth
the pool started with, that is the capital a price costs to hold, not what it costs to lose. -/
theorem price_needs_money (r : Reserves) (P k0 : Nat) (deep : k0 ≤ r.k) (has : 0 < r.base) (read : P ≤ r.price) :
    P * k0 ≤ r.quote * r.quote * SCALE := by
  have a : P * r.base ≤ r.quote * SCALE := (Nat.le_div_iff_mul_le has).mp read
  calc P * k0 ≤ P * (r.base * r.quote) := Nat.mul_le_mul_left _ deep
    _ = P * r.base * r.quote := (Nat.mul_assoc _ _ _).symm
    _ ≤ r.quote * SCALE * r.quote := Nat.mul_le_mul_right _ a
    _ = r.quote * r.quote * SCALE := by rw [Nat.mul_assoc, Nat.mul_comm SCALE, ← Nat.mul_assoc]

/-- `a / b`, rounded up. -/
def ceilDiv (a b : Nat) : Nat := (a + b - 1) / b

theorem le_ceil_mul (a b : Nat) (hb : 0 < b) : a ≤ ceilDiv a b * b := by
  unfold ceilDiv
  have d := Nat.div_add_mod (a + b - 1) b
  have m := Nat.mod_lt (a + b - 1) hb
  rw [Nat.mul_comm] at d
  omega

/-- One pool: what it holds, who owns how much of it, and the price it had before the slot `seen` began. -/
structure Pool where
  res : Reserves
  shares : List Nat
  seen : Nat
  mark : Nat
deriving DecidableEq, Repr

/-- The first thing that happens to a pool in a new slot: it writes down the price it has, before anything else. -/
def Pool.touch (p : Pool) (now : Nat) : Pool :=
  if p.seen < now then { p with seen := now, mark := p.res.price } else p

/-- What governance reads from the pool in slot `now`. -/
def Pool.reading (p : Pool) (now : Nat) : Nat := (p.touch now).mark

inductive Act where
  | buy (x : Nat)
  | sell (x : Nat)
  /-- Owner `i` adds liquidity for `s` new shares and pays both kinds, rounded up. -/
  | add (i s : Nat)
  /-- Owner `i` gives back `s` shares and takes both kinds, rounded down. -/
  | remove (i s : Nat)
deriving Repr

/-- `none`: refused. Trading and adding only while the proposal is open, removing only after it is decided. -/
def Pool.apply (p : Pool) (isOpen : Bool) : Act → Option Pool
  | .buy x =>
    if isOpen = true ∧ 0 < p.res.base ∧ 0 < p.res.quote then some { p with res := p.res.buy x } else none
  | .sell x =>
    if isOpen = true ∧ 0 < p.res.base ∧ 0 < p.res.quote then some { p with res := p.res.sell x } else none
  | .add i s =>
    if isOpen = true ∧ i < p.shares.length ∧ 0 < total p.shares then
      some { p with
        res := { base := p.res.base + ceilDiv (p.res.base * s) (total p.shares),
                 quote := p.res.quote + ceilDiv (p.res.quote * s) (total p.shares) },
        shares := put p.shares i (bal p.shares i + s) }
    else none
  | .remove i s =>
    if isOpen = false ∧ i < p.shares.length ∧ s ≤ bal p.shares i then
      some { p with
        res := { base := p.res.base - p.res.base * s / total p.shares,
                 quote := p.res.quote - p.res.quote * s / total p.shares },
        shares := put p.shares i (bal p.shares i - s) }
    else none

/-- Anything done to the pool in slot `now`. -/
def Pool.step (p : Pool) (isOpen : Bool) (now : Nat) (a : Act) : Option Pool := (p.touch now).apply isOpen a

/-- Several things done in the same slot, in their order. -/
def Pool.run (p : Pool) (isOpen : Bool) (now : Nat) : List Act → Option Pool
  | [] => some p
  | a :: as =>
    match p.step isOpen now a with
    | none => none
    | some q => q.run isOpen now as

theorem apply_keeps_mark (p q : Pool) (o : Bool) (a : Act) (h : p.apply o a = some q) :
    q.seen = p.seen ∧ q.mark = p.mark := by
  cases a <;> simp only [Pool.apply] at h <;> split at h <;>
    first
      | (injection h with h; subst h; exact ⟨rfl, rfl⟩)
      | cases h

theorem touch_seen (p : Pool) (now : Nat) : ¬ (p.touch now).seen < now := by
  unfold Pool.touch; split
  · exact Nat.lt_irrefl _
  · assumption

theorem touch_again (p : Pool) (now : Nat) (h : ¬ p.seen < now) : p.touch now = p := by
  unfold Pool.touch; simp [h]

/-- P4. Whatever is done to a pool in a slot, the reading of that slot stays what it was. -/
theorem step_keeps_reading (p q : Pool) (o : Bool) (now : Nat) (a : Act) (h : p.step o now a = some q) :
    q.reading now = p.reading now := by
  have k := apply_keeps_mark _ _ _ _ h
  have s : ¬ q.seen < now := by rw [k.1]; exact touch_seen p now
  unfold Pool.reading
  rw [touch_again q now s]; exact k.2

/-- P5. Flash-loan resistance. Money that enters and leaves inside one slot, in any number of trades of any size,
moves the reading of that slot by nothing. -/
theorem flash_moves_nothing (p q : Pool) (o : Bool) (now : Nat) (acts : List Act) (h : p.run o now acts = some q) :
    q.reading now = p.reading now := by
  induction acts generalizing p with
  | nil => simp only [Pool.run] at h; injection h with h; subst h; rfl
  | cons a as ih =>
    simp only [Pool.run] at h
    split at h
    · cases h
    · rename_i r e
      rw [ih r h]; exact step_keeps_reading p r o now a e

/-- P6. The reading of a new slot is the price the pool was left with before that slot: a price counts only once it
has been left standing across a slot boundary, where anybody can trade against it. -/
theorem reading_is_last_close (p : Pool) (now : Nat) (new : p.seen < now) : p.reading now = p.res.price := by
  unfold Pool.reading Pool.touch; simp [new]

theorem touch_res (p : Pool) (now : Nat) : (p.touch now).res = p.res ∧ (p.touch now).shares = p.shares := by
  unfold Pool.touch; split <;> exact ⟨rfl, rfl⟩

/-- P7. Liquidity is locked while the proposal is open: nothing that is accepted lowers `base * quote` or the number
of shares. -/
theorem locked_while_open (p q : Pool) (now : Nat) (a : Act) (h : p.step true now a = some q) :
    p.res.k ≤ q.res.k ∧ total p.shares ≤ total q.shares := by
  obtain ⟨tr, ts⟩ := touch_res p now
  unfold Pool.step at h
  cases a with
  | buy x =>
    simp only [Pool.apply] at h; split at h
    · injection h with h; subst h; exact ⟨tr ▸ k_buy _ _, by rw [ts]; exact Nat.le_refl _⟩
    · cases h
  | sell x =>
    simp only [Pool.apply] at h; split at h
    · injection h with h; subst h; exact ⟨tr ▸ k_sell _ _, by rw [ts]; exact Nat.le_refl _⟩
    · cases h
  | add i s =>
    simp only [Pool.apply] at h; split at h
    · rename_i c; injection h with h; subst h
      have t := total_put (p.touch now).shares i (bal (p.touch now).shares i + s) c.2.1
      refine ⟨?_, ?_⟩
      · rw [tr]; exact Nat.mul_le_mul (Nat.le_add_right _ _) (Nat.le_add_right _ _)
      · show total p.shares ≤ total (put _ _ _); rw [← ts]; omega
    · cases h
  | remove i s =>
    simp only [Pool.apply] at h; split at h
    · rename_i c; exact absurd c.1 (by simp)
    · cases h

/-- P8. While the proposal is open, taking liquidity out is refused. -/
theorem remove_refused_while_open (p : Pool) (now i s : Nat) : p.step true now (.remove i s) = none := by
  simp [Pool.step, Pool.apply]

/-- P9. The depth a pool was opened with is still there after any number of accepted steps, in any slots. -/
theorem depth_kept (p q : Pool) (now minK : Nat) (acts : List Act) (deep : minK ≤ p.res.k)
    (h : p.run true now acts = some q) : minK ≤ q.res.k := by
  induction acts generalizing p with
  | nil => simp only [Pool.run] at h; injection h with h; subst h; exact deep
  | cons a as ih =>
    simp only [Pool.run] at h
    split at h
    · cases h
    · rename_i r e
      exact ih r (Nat.le_trans deep (locked_while_open p r now a e).1) h

/-- P10. Adding liquidity takes nothing from the owners already there: per share, the pool holds at least what it held. -/
theorem add_fair (res s t : Nat) (ht : 0 < t) : res * (t + s) ≤ (res + ceilDiv (res * s) t) * t := by
  rw [Nat.mul_add, Nat.add_mul]
  exact Nat.add_le_add_left (le_ceil_mul _ _ ht) _

/-- P11. Removing takes nothing from the owners who stay, and never more than the pool holds. -/
theorem remove_fair (res s t : Nat) (st : s ≤ t) :
    res * s / t ≤ res ∧ res * (t - s) ≤ (res - res * s / t) * t := by
  have within : res * s / t ≤ res := Nat.div_le_of_le_mul (by rw [Nat.mul_comm t res]; exact Nat.mul_le_mul_left _ st)
  refine ⟨within, ?_⟩
  rw [Nat.mul_sub, Nat.sub_mul]
  exact Nat.sub_le_sub_left (Nat.div_mul_le_self _ _) _

/-- P12. The last owner out takes everything that is left: nothing stays behind without an owner. -/
theorem last_out_takes_all (res t : Nat) (ht : 0 < t) : res - res * t / t = 0 := by
  rw [Nat.mul_div_cancel _ ht]; exact Nat.sub_self _

/-- P13. One observation moves what governance counts by one step at most, whatever the pool says. -/
theorem one_observation_one_step (t : Twap) (now obs step : Nat) :
    (t.observe now obs step).last ≤ t.last + step := by
  unfold Twap.observe; split
  · exact Nat.le_add_right _ _
  · exact clamp_le _ _ _

end PercGov.Pool
