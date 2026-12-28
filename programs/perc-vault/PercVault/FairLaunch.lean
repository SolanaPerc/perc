/-!
# Fair Launch: one price for everyone, refunds for the rest

People commit coins toward funding a market's pool before a deadline. If the commitments do not reach the
target, everyone is refunded in full. If they do, at most `cap` is accepted and each person's accepted part is
their commitment scaled by the same ratio, rounded down; the rest of their commitment is refunded.

Rules for a program that does not exist on Solana yet.
-/
namespace PercVault.FairLaunch

/-- What the raise accepts in total: the commitments, at most the cap. -/
def accepted (total cap : Nat) : Nat := min total cap

/-- One person's accepted part when the raise succeeds: the same ratio for everyone, rounded down. -/
def alloc (c total cap : Nat) : Nat := c * accepted total cap / total

/-- What a person is charged: nothing when the target was missed, else their allocation. -/
def charged (c total target cap : Nat) : Nat := if total < target then 0 else alloc c total cap

/-- What a person gets back. -/
def refund (c total target cap : Nat) : Nat := c - charged c total target cap

theorem accepted_le_total (total cap : Nat) : accepted total cap ≤ total := Nat.min_le_left _ _
theorem accepted_le_cap (total cap : Nat) : accepted total cap ≤ cap := Nat.min_le_right _ _

/-- Nobody is charged more than they committed. -/
theorem alloc_le_commit (c total cap : Nat) : alloc c total cap ≤ c := by
  unfold alloc
  apply Nat.div_le_of_le_mul
  rw [Nat.mul_comm total c]
  exact Nat.mul_le_mul_left c (accepted_le_total total cap)

theorem charged_le_commit (c total target cap : Nat) : charged c total target cap ≤ c := by
  unfold charged
  split
  · exact Nat.zero_le _
  · exact alloc_le_commit c total cap

/-- Every commitment is fully accounted for: charged plus refunded is what was committed. -/
theorem charged_add_refund (c total target cap : Nat) :
    charged c total target cap + refund c total target cap = c := by
  have h := charged_le_commit c total target cap
  unfold refund
  omega

/-- A raise that misses its target refunds everyone in full. -/
theorem missed_target_refunds_all (c total target cap : Nat) (h : total < target) :
    refund c total target cap = c := by
  unfold refund charged
  simp [h]

/-- Scaled-down parts never add up to more than the scaled total (before dividing). -/
theorem scaled_sum_le (cs : List Nat) (k t : Nat) :
    (cs.map (fun c => c * k / t)).sum * t ≤ cs.sum * k := by
  induction cs with
  | nil => simp
  | cons c rest ih =>
    simp only [List.map_cons, List.sum_cons]
    have h := Nat.div_mul_le_self (c * k) t
    rw [Nat.add_mul, Nat.add_mul]
    omega

/-- All allocations together never exceed what the raise accepts, so never the cap. -/
theorem allocations_within_accepted (cs : List Nat) (cap : Nat) (h : 0 < cs.sum) :
    (cs.map (fun c => alloc c cs.sum cap)).sum ≤ accepted cs.sum cap := by
  have hs := scaled_sum_le cs (accepted cs.sum cap) cs.sum
  have hs' : (cs.map (fun c => alloc c cs.sum cap)).sum * cs.sum ≤ accepted cs.sum cap * cs.sum := by
    rw [Nat.mul_comm (accepted cs.sum cap) cs.sum]
    exact hs
  exact Nat.le_of_mul_le_mul_right hs' h

theorem allocations_within_cap (cs : List Nat) (cap : Nat) (h : 0 < cs.sum) :
    (cs.map (fun c => alloc c cs.sum cap)).sum ≤ cap :=
  Nat.le_trans (allocations_within_accepted cs cap h) (accepted_le_cap _ _)

/-- A larger commitment is never allocated less: the same ratio for everyone. -/
theorem alloc_monotone (c d total cap : Nat) (h : c ≤ d) : alloc c total cap ≤ alloc d total cap := by
  unfold alloc
  exact Nat.div_le_div_right (Nat.mul_le_mul_right _ h)

end PercVault.FairLaunch
