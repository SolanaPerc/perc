/-!
# One prefunded PERC round

All amounts are whole base units. First round down the full allocation, then round down
the part earned by the exit slot. A zero denominator in natural-number division gives zero.
-/
set_option autoImplicit false
namespace PercFarm

def allocation (budget stake total : Nat) : Nat := budget * stake / total

def elapsed (start duration slot : Nat) : Nat := min (slot - start) duration

def reward (budget stake total start duration slot : Nat) : Nat :=
  allocation budget stake total * elapsed start duration slot / duration

theorem zero_total (b s a d t : Nat) : reward b s 0 a d t = 0 := by
  simp [reward, allocation]

theorem zero_duration (b s n a t : Nat) : reward b s n a 0 t = 0 := by
  simp [reward]

theorem before_or_at_start (b s n a d t : Nat) (h : t ≤ a) : reward b s n a d t = 0 := by
  simp [reward, elapsed, Nat.sub_eq_zero_of_le h]

theorem fully_earned (b s n a d t : Nat) (hd : 0 < d) (ht : a + d ≤ t) :
    reward b s n a d t = allocation b s n := by
  have h : d ≤ t - a := by omega
  unfold reward elapsed
  rw [Nat.min_eq_right h, Nat.mul_div_cancel _ hd]

theorem waiting_never_reduces_reward (b s n a d t u : Nat) (h : t ≤ u) :
    reward b s n a d t ≤ reward b s n a d u := by
  apply Nat.div_le_div_right
  apply Nat.mul_le_mul_left
  unfold elapsed
  omega

theorem reward_le_allocation (b s n a d t : Nat) : reward b s n a d t ≤ allocation b s n := by
  unfold reward
  apply Nat.div_le_of_le_mul
  rw [Nat.mul_comm d]
  exact Nat.mul_le_mul_left _ (Nat.min_le_right _ _)

theorem allocation_le_budget (b s n : Nat) (h : s ≤ n) : allocation b s n ≤ b := by
  apply Nat.div_le_of_le_mul
  rw [Nat.mul_comm n]
  exact Nat.mul_le_mul_left _ h

theorem reward_le_budget (b s n a d t : Nat) (h : s ≤ n) : reward b s n a d t ≤ b :=
  Nat.le_trans (reward_le_allocation ..) (allocation_le_budget _ _ _ h)

/-- A range check on the two products used in the reward formula. -/
theorem products_fit_128 (b s n a d t : Nat) (h : s ≤ n)
    (hb : b < 2 ^ 64) (hs : s < 2 ^ 64) (hd : d < 2 ^ 64) :
    b * s < 2 ^ 128 ∧ allocation b s n * elapsed a d t < 2 ^ 128 := by
  have hm : (2 ^ 64 - 1) * (2 ^ 64 - 1) < (2 ^ 128 : Nat) := by decide
  have hu := allocation_le_budget b s n h
  have hv : elapsed a d t ≤ d := Nat.min_le_right _ _
  constructor <;> apply Nat.lt_of_le_of_lt _ hm <;> apply Nat.mul_le_mul <;> omega

theorem reward_bound (b s n a d t : Nat) : reward b s n a d t * n ≤ b * s :=
  Nat.le_trans (Nat.mul_le_mul_right n (reward_le_allocation ..)) (Nat.div_mul_le_self _ _)

/-- Each pair is a stake and its own exit slot. -/
def rewards (b n a d : Nat) (xs : List (Nat × Nat)) : Nat :=
  (xs.map fun p => reward b p.1 n a d p.2).sum

theorem rewards_bound (b n a d : Nat) (xs : List (Nat × Nat)) :
    rewards b n a d xs * n ≤ b * (xs.map Prod.fst).sum := by
  induction xs with
  | nil => simp [rewards]
  | cons p rest ih =>
    simp only [rewards, List.map_cons, List.sum_cons, Nat.add_mul, Nat.mul_add]
    exact Nat.add_le_add (reward_bound ..) ih

/-- Across arbitrary exit times the prefunding covers all rewards, including an empty round. -/
theorem rewards_within_budget (b a d : Nat) (xs : List (Nat × Nat)) :
    rewards b (xs.map Prod.fst).sum a d xs ≤ b := by
  rcases Nat.eq_zero_or_pos (xs.map Prod.fst).sum with h | h
  · rw [h]
    clear h
    induction xs with
    | nil => simp [rewards]
    | cons p rest ih =>
      unfold rewards at *
      simpa [zero_total] using ih
  · exact Nat.le_of_mul_le_mul_right (rewards_bound ..) h

-- Rounding the full allocation first matters: floor(5/3) * 2 / 3 pays zero.
example : reward 5 1 3 10 3 12 = 0 := by decide
example : reward 5 1 3 10 3 13 = 1 := by decide
example : rewards 101 4 10 8 [(1, 14), (3, 20)] = 87 := by decide
end PercFarm
