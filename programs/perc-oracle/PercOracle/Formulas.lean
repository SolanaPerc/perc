/-!
# The three numbers

The arithmetic of `percHoldersValue`, `percVolumeValue` and `percProfitValue` in `src/lib/perc-metric.ts`, on
the inputs a published snapshot lists. These theorems are about the formula. They say nothing about whether the
inputs are complete or true: the inputs come from PERC's server and one RPC provider.
-/
namespace PercOracle.Formulas

/-- Holders: token accounts holding more than zero. -/
def holders (balances : List Nat) : Nat := (balances.filter (0 < ·)).length

/-- One listed fill. `counted`: its kind is `buy` or `sell` and both numbers are present. -/
structure Fill where
  counted : Bool
  qty : Nat
  price : Nat
deriving DecidableEq, Repr

/-- A fill's size in millionths of a dollar, rounded down: `qty * price / 1_000_000`. -/
def Fill.micro (f : Fill) : Nat := if f.counted ∧ 0 < f.qty ∧ 0 < f.price then f.qty * f.price / 1000000 else 0

def microSum : List Fill → Nat
  | [] => 0
  | f :: fs => f.micro + microSum fs

/-- 24-hour volume: one hundred, plus whole dollars. -/
def volume (fills : List Fill) : Nat := 100 + microSum fills / 1000000

/-- A list's holders never exceed its accounts. -/
theorem holders_le_accounts (bs : List Nat) : holders bs ≤ bs.length := List.length_filter_le _ _

/-- An empty account adds no holder; a funded one adds exactly one. -/
theorem holders_cons (b : Nat) (bs : List Nat) : holders (b :: bs) = holders bs + if 0 < b then 1 else 0 := by
  unfold holders; by_cases h : 0 < b <;> simp [h]

/-- The volume number is never below its floor of one hundred. -/
theorem volume_ge_floor (fills : List Fill) : 100 ≤ volume fills := Nat.le_add_right _ _

/-- With no counted fill the volume is exactly one hundred. -/
theorem volume_empty : volume [] = 100 := rfl

/-- One more fill never lowers the number. -/
theorem volume_mono (f : Fill) (fills : List Fill) : volume fills ≤ volume (f :: fills) := by
  show 100 + microSum fills / 1000000 ≤ 100 + (f.micro + microSum fills) / 1000000
  have : microSum fills / 1000000 ≤ (f.micro + microSum fills) / 1000000 := Nat.div_le_div_right (Nat.le_add_left _ _)
  omega

/-- The order in which a snapshot lists its fills does not matter. -/
theorem volume_perm (a b : List Fill) (h : a.Perm b) : volume a = volume b := by
  have : microSum a = microSum b := by
    induction h with
    | nil => rfl
    | cons x _ ih => simp [microSum, ih]
    | swap x y l => simp only [microSum]; omega
    | trans _ _ ih1 ih2 => exact ih1.trans ih2
  unfold volume; rw [this]

/-- Rounding only ever lowers a fill: its counted size, in millionths, is at most `qty * price / 10^6`, and
    falls short of it by less than one millionth of a dollar. -/
theorem micro_rounds_down (f : Fill) : f.micro * 1000000 ≤ f.qty * f.price := by
  unfold Fill.micro; split
  · exact Nat.div_mul_le_self _ _
  · simp

/-- The "above zero" test on a fill is redundant: a fill with a zero quantity or price counts for nothing either
    way. So the formula is `floor(qty * price / 10^6)` over every counted fill. -/
theorem micro_eq (f : Fill) (h : f.counted = true) : f.micro = f.qty * f.price / 1000000 := by
  unfold Fill.micro
  by_cases hq : 0 < f.qty <;> by_cases hp : 0 < f.price <;> simp_all

/-- The sum of amounts above zero (`x > 0 ? x : 0`). -/
def sumPos : List Int → Int
  | [] => 0
  | x :: xs => (if 0 < x then x else 0) + sumPos xs

theorem sumPos_nonneg (xs : List Int) : 0 ≤ sumPos xs := by
  induction xs with
  | nil => exact Int.le_refl 0
  | cons x xs ih => unfold sumPos; split <;> omega

/-- Whole dollars of a net amount in millionths, rounded down below zero as well, written as the client writes
    it: `net >= 0 ? net / 10^6 : -((-net + 10^6 - 1) / 10^6)`. -/
def dollars (net : Int) : Int :=
  if 0 ≤ net then ((net.toNat / 1000000 : Nat) : Int) else -((((-net).toNat + 999999) / 1000000 : Nat) : Int)

/-- Free balances plus withdrawals minus deposits, in millionths of a dollar. -/
def net (balances deposits withdrawals : List Int) : Int := sumPos balances + sumPos withdrawals - sumPos deposits

/-- Trader result: 100,000 plus whole dollars of the net amount, never under one. -/
def profit (balances deposits withdrawals : List Int) : Nat :=
  let v := 100000 + dollars (net balances deposits withdrawals)
  if 1 < v then v.toNat else 1

/-- `dollars` is the floor: the largest whole number of dollars not above the net amount, on both sides of zero. -/
theorem dollars_is_floor (n : Int) : dollars n * 1000000 ≤ n ∧ n < (dollars n + 1) * 1000000 := by
  unfold dollars; split <;> omega

/-- The trader-result number is never below one, so a post of it is never refused for being zero. -/
theorem profit_ge_one (b d w : List Int) : 1 ≤ profit b d w := by
  unfold profit; simp only; split <;> omega

/-- Above its floor the number is exactly 100,000 plus the floored dollars. -/
theorem profit_exact (b d w : List Int) (h : 1 < 100000 + dollars (net b d w)) :
    (profit b d w : Int) = 100000 + dollars (net b d w) := by
  simp only [profit, h, ite_true]; omega

/-- **Where the number stops telling the truth.** Once traders are down by 99,999 dollars or more the number
    is pinned at one and no longer follows the result. -/
theorem profit_pinned (b d w : List Int) (h : net b d w < -99999 * 1000000) : profit b d w = 1 := by
  have := dollars_is_floor (net b d w)
  unfold profit; simp only; split <;> omega

end PercOracle.Formulas
