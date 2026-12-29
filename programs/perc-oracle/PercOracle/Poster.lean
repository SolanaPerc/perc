import PercOracle.MetricProofs
/-!
# The value the site chooses to post

A model of `percMetricStep`, `percMetricNextValue` and `percMetricPostValue` in `src/lib/perc-metric.ts`: the
off-chain code that picks which whole value to post so that the program accepts it. The theorems tie that
choice to the program's rules in `Metric.lean`: the choice is never refused, never overshoots the target, and
they say exactly when it makes progress.

These are theorems about two models. The TypeScript is compared with the model on `vectors/` by a test.
-/
namespace PercOracle

/-- `percMetricStep` (unbounded integers: no truncation, no saturation). -/
def clientStep (last target m : Nat) : Nat :=
  let r := max (last * m / 10000) 1
  if target > last then min target (last + r) else max target (last - r)

/-- `percMetricNextValue` after the first post: whole units, rounded towards the last value. -/
def nextValue (u m last target : Nat) : Nat :=
  let price := clientStep (last * u) (target * u) m
  if target > last then price / u else (price + u - 1) / u

/-- `percMetricPostValue`: the target before any post; the feed's own value while the wait (plus one slot of
    slack) is not over or the target is already there; otherwise one step. -/
def postValue (s : State) (slot target : Nat) : Nat :=
  if s.spec.posts = 0 then target
  else if target = s.spec.value ∨ slot < s.spec.slot + s.spec.terms.minSlots + 1 then s.spec.value
  else nextValue s.spec.terms.unit s.spec.terms.maxMove s.spec.value target

private theorem floor_bounds (a u : Nat) (hu : 0 < u) : a / u * u ≤ a ∧ a < a / u * u + u := by
  have h1 := Nat.div_add_mod a u
  have h2 := Nat.mod_lt a hu
  have h3 : u * (a / u) = a / u * u := Nat.mul_comm _ _
  omega

private theorem ceil_bounds (a u : Nat) (hu : 0 < u) : a ≤ (a + u - 1) / u * u ∧ (a + u - 1) / u * u < a + u := by
  have := floor_bounds (a + u - 1) u hu
  omega

/-- The chosen value lies between the last value and the target, and its price is within the room. -/
theorem nextValue_bounds (u m last target : Nat) (hu : 0 < u) (h0 : 0 < last) (hm : m ≤ MOVE_CAP)
    (hl : last * u < U64) :
    let v := nextValue u m last target
    let r := max (last * u * m / 10000) 1
    (last < target → last ≤ v ∧ v ≤ target ∧ v * u ≤ last * u + r) ∧
    (target ≤ last → target ≤ v ∧ v ≤ last ∧ last * u ≤ v * u + r) := by
  intro v r
  have hrdef : r = max (last * u * m / 10000) 1 := rfl
  have hq := room_le_quarter (last * u) m hl hm
  rw [room_exact (last * u) m hl hm, ← hrdef] at hq
  clear_value r
  have hrl : r ≤ last * u := by
    have : 0 < last * u := Nat.mul_pos h0 hu
    simp only [Nat.max_def] at hq; split at hq <;> omega
  constructor
  · intro hlt
    have hv : v = min (target * u) (last * u + r) / u := by
      show nextValue u m last target = _
      unfold nextValue clientStep
      have : target * u > last * u := Nat.mul_lt_mul_of_pos_right hlt hu
      simp [hlt, this, ← hrdef]
    have hfl := floor_bounds (min (target * u) (last * u + r)) u hu
    rw [← hv] at hfl
    have hT : last * u < target * u := Nat.mul_lt_mul_of_pos_right hlt hu
    have hmin1 : min (target * u) (last * u + r) ≤ target * u := Nat.min_le_left _ _
    have hmin2 : min (target * u) (last * u + r) ≤ last * u + r := Nat.min_le_right _ _
    have hmin3 : last * u ≤ min (target * u) (last * u + r) := by
      simp only [Nat.min_def]; split <;> omega
    refine ⟨?_, ?_, by omega⟩
    · have : last * u < (v + 1) * u := by rw [Nat.add_mul]; omega
      have := Nat.lt_of_mul_lt_mul_right this
      omega
    · exact Nat.le_of_mul_le_mul_right (by omega) hu
  · intro hle
    have hv : v = (max (target * u) (last * u - r) + u - 1) / u := by
      show nextValue u m last target = _
      unfold nextValue clientStep
      have h1 : ¬ target > last := by omega
      have h2 : ¬ target * u > last * u := by
        have := Nat.mul_le_mul_right u hle; omega
      simp [h1, h2, ← hrdef]
    have hc := ceil_bounds (max (target * u) (last * u - r)) u hu
    rw [← hv] at hc
    have hT : target * u ≤ last * u := Nat.mul_le_mul_right u hle
    have hmax1 : target * u ≤ max (target * u) (last * u - r) := Nat.le_max_left _ _
    have hmax2 : last * u - r ≤ max (target * u) (last * u - r) := Nat.le_max_right _ _
    have hmax3 : max (target * u) (last * u - r) ≤ last * u := by
      simp only [Nat.max_def]; split <;> omega
    refine ⟨?_, ?_, by omega⟩
    · exact Nat.le_of_mul_le_mul_right (by omega) hu
    · have : v * u < (last + 1) * u := by rw [Nat.add_mul]; omega
      have := Nat.lt_of_mul_lt_mul_right this
      omega

/-- **The site's choice passes the program's step check.** Whatever the target, the price of the chosen value
    satisfies `step(last, price, max_move) == price`. -/
theorem nextValue_passes_step (u m last target : Nat) (hu : 0 < u) (h0 : 0 < last) (hm : m ≤ MOVE_CAP)
    (hl : last * u ≤ MAX_PRICE) (ht : target * u ≤ MAX_PRICE) :
    step (last * u) (nextValue u m last target * u) m = some (nextValue u m last target * u) := by
  have hl64 : last * u < U64 := by simp only [MAX_PRICE, U64] at *; omega
  have hb := nextValue_bounds u m last target hu h0 hm hl64
  simp only at hb
  have hpos : 0 < last * u := Nat.mul_pos h0 hu
  have hv64 : nextValue u m last target * u < U64 := by
    rcases Nat.lt_or_ge last target with h | h
    · have := Nat.mul_le_mul_right u (hb.1 h).2.1
      simp only [MAX_PRICE, U64] at *; omega
    · have := Nat.mul_le_mul_right u (hb.2 h).2.1
      simp only [MAX_PRICE, U64] at *; omega
  apply (step_accepts_iff _ _ _ hpos hl64 hv64 hm).2
  rcases Nat.lt_or_ge last target with h | h
  · obtain ⟨h1, -, h3⟩ := hb.1 h
    have := Nat.mul_le_mul_right u h1
    exact ⟨h3, by omega⟩
  · obtain ⟨-, h2, h3⟩ := hb.2 h
    have := Nat.mul_le_mul_right u h2
    exact ⟨by omega, h3⟩

/-- **When the number can move.** If `last * max_move ≥ 10000` (the step is worth at least one whole unit) and
    the target differs from the last value, the chosen value differs from the last value. -/
theorem nextValue_moves (u m last target : Nat) (hu : 0 < u) (h0 : 0 < last) (hm : m ≤ MOVE_CAP)
    (hl : last * u < U64) (hstep : 10000 ≤ last * m) (hne : target ≠ last) :
    nextValue u m last target ≠ last := by
  have hr : u ≤ last * u * m / 10000 := by
    apply (Nat.le_div_iff_mul_le (by decide)).2
    have : u * 10000 ≤ u * (last * m) := Nat.mul_le_mul_left u hstep
    have e : u * (last * m) = last * u * m := by rw [Nat.mul_comm last u, Nat.mul_assoc]
    omega
  have hq := room_le_quarter (last * u) m hl hm
  rw [room_exact (last * u) m hl hm] at hq
  generalize hrdef : max (last * u * m / 10000) 1 = r at hq
  have hru : u ≤ r := by rw [← hrdef]; exact Nat.le_trans hr (Nat.le_max_left _ _)
  have hrl : r ≤ last * u := by
    have : 0 < last * u := Nat.mul_pos h0 hu
    simp only [Nat.max_def] at hq; split at hq <;> omega
  rcases Nat.lt_or_ge last target with hlt | hge
  · have hv : nextValue u m last target = min (target * u) (last * u + r) / u := by
      unfold nextValue clientStep
      have : target * u > last * u := Nat.mul_lt_mul_of_pos_right hlt hu
      simp [hlt, this, hrdef]
    have hT : (last + 1) * u ≤ target * u := Nat.mul_le_mul_right u hlt
    have hmin : (last + 1) * u ≤ min (target * u) (last * u + r) := by
      rw [Nat.add_mul] at *; simp only [Nat.min_def]; split <;> omega
    have := (Nat.le_div_iff_mul_le hu).2 hmin
    omega
  · have hlt : target < last := by omega
    have hv : nextValue u m last target = (max (target * u) (last * u - r) + u - 1) / u := by
      unfold nextValue clientStep
      have h1 : ¬ target > last := by omega
      have h2 : ¬ target * u > last * u := by
        have := Nat.mul_le_mul_right u hge; omega
      simp [h1, h2, hrdef]
    have hT : (target + 1) * u ≤ last * u := Nat.mul_le_mul_right u hlt
    have hmax : max (target * u) (last * u - r) + u - 1 < last * u := by
      rw [Nat.add_mul] at hT; simp only [Nat.max_def]; split <;> omega
    have := (Nat.div_lt_iff_lt_mul hu).2 hmax
    omega

/-- **Where a number is stuck.** With a unit above one and a step worth less than one whole unit, the chosen
    value is the last value, whatever the target: the feed cannot move from there by this code. For the terms
    in use (2%, unit 10,000) that is every value below 50. -/
theorem nextValue_stuck (u m last target : Nat) (hu : 1 < u) (h0 : 0 < last)
    (hstuck : last * u * m / 10000 < u) :
    nextValue u m last target = last := by
  have hu0 : 0 < u := by omega
  have hr : max (last * u * m / 10000) 1 < u := by simp only [Nat.max_def]; split <;> omega
  generalize hrdef : max (last * u * m / 10000) 1 = r at hr
  have hlu : u ≤ last * u := by
    have := Nat.mul_le_mul_right u h0; omega
  rcases Nat.lt_or_ge last target with hlt | hge
  · have hv : nextValue u m last target = min (target * u) (last * u + r) / u := by
      unfold nextValue clientStep
      have : target * u > last * u := Nat.mul_lt_mul_of_pos_right hlt hu0
      simp [hlt, this, hrdef]
    have hT : (last + 1) * u ≤ target * u := Nat.mul_le_mul_right u hlt
    rw [Nat.add_mul] at hT
    have e : min (target * u) (last * u + r) = last * u + r := by simp only [Nat.min_def]; split <;> omega
    rw [hv, e, Nat.mul_comm last u, Nat.mul_add_div hu0, Nat.div_eq_of_lt hr]; rfl
  · have hv : nextValue u m last target = (max (target * u) (last * u - r) + u - 1) / u := by
      unfold nextValue clientStep
      have h1 : ¬ target > last := by omega
      have h2 : ¬ target * u > last * u := by
        have := Nat.mul_le_mul_right u hge; omega
      simp [h1, h2, hrdef]
    rcases Nat.eq_or_lt_of_le hge with heq | hlt
    · subst heq
      have e : max (target * u) (target * u - r) = target * u := by simp only [Nat.max_def]; split <;> omega
      rw [hv, e]
      have : target * u + u - 1 = u * target + (u - 1) := by rw [Nat.mul_comm]; omega
      rw [this, Nat.mul_add_div hu0, Nat.div_eq_of_lt (by omega)]; rfl
    · have hT : (target + 1) * u ≤ last * u := Nat.mul_le_mul_right u hlt
      rw [Nat.add_mul] at hT
      have e : max (target * u) (last * u - r) = last * u - r := by simp only [Nat.max_def]; split <;> omega
      rw [hv, e]
      have h3 : last * u - r + u - 1 = u * (last - 1) + (2 * u - r - 1) := by
        have : u * (last - 1) = last * u - u := by rw [Nat.mul_sub, Nat.mul_one, Nat.mul_comm]
        omega
      have hrpos : 0 < r := by rw [← hrdef]; exact Nat.lt_of_lt_of_le Nat.zero_lt_one (Nat.le_max_right _ _)
      have h4 : 2 * u - r - 1 = u + (u - r - 1) := by omega
      rw [h3, Nat.mul_add_div hu0, h4, Nat.add_div_left _ hu0, Nat.div_eq_of_lt (by omega)]
      omega

/-- **The site's post is never refused.** From a valid state, for any target the program could hold, the value
    `percMetricPostValue` picks is accepted by `post` at the current slot: before the first post, while waiting
    (a refresh), and when stepping. -/
theorem client_post_accepted (s : State) (v : Valid s) (slot target evidence : Nat)
    (ht0 : 0 < target) (htmax : target * s.spec.terms.unit ≤ MAX_PRICE) (hroom : s.spec.posts + 1 < U64) :
    ∃ s', post s { poster := true, accounts := true, value := postValue s slot target, evidence, slot } = .ok s' := by
  obtain ⟨hu, -, -, hm, -⟩ := v.terms
  unfold postValue
  split
  · rename_i hp
    obtain ⟨s', h, -⟩ := first_post_is_free s hp target evidence slot (Nat.mul_pos ht0 hu) htmax
    exact ⟨s', h⟩
  · rename_i hp
    have hp : 0 < s.spec.posts := Nat.pos_of_ne_zero hp
    split
    · exact refresh_always_accepted s v hp hroom evidence slot
    · rename_i hgo
      obtain ⟨hpos, hmax, hval, -⟩ := v.posted hp
      have hlast0 : 0 < s.spec.value := by
        apply Nat.pos_of_ne_zero; intro h0; rw [h0] at hval; omega
      have hlmax : s.spec.value * s.spec.terms.unit ≤ MAX_PRICE := by omega
      have hl64 : s.spec.value * s.spec.terms.unit < U64 := by simp only [MAX_PRICE, U64] at *; omega
      have hstep := nextValue_passes_step s.spec.terms.unit s.spec.terms.maxMove s.spec.value target hu hlast0 hm hlmax htmax
      have hb := nextValue_bounds s.spec.terms.unit s.spec.terms.maxMove s.spec.value target hu hlast0 hm hl64
      simp only at hb
      generalize nextValue s.spec.terms.unit s.spec.terms.maxMove s.spec.value target = nv at *
      have hnv : 0 < nv ∧ nv * s.spec.terms.unit ≤ MAX_PRICE := by
        rcases Nat.lt_or_ge s.spec.value target with h | h
        · obtain ⟨h1, h2, -⟩ := hb.1 h
          have := Nat.mul_le_mul_right s.spec.terms.unit h2
          exact ⟨by omega, by omega⟩
        · obtain ⟨h1, h2, -⟩ := hb.2 h
          have := Nat.mul_le_mul_right s.spec.terms.unit h2
          exact ⟨by omega, by omega⟩
      refine ⟨_, (post_ok_iff _ _ _).2 ⟨(accepted_iff _ _).2 ⟨rfl, rfl, Nat.mul_pos hnv.1 hu, hnv.2, ?_, hroom⟩, rfl⟩⟩
      intro _ _
      refine ⟨?_, ?_⟩
      · have := satAdd_le s.spec.slot s.spec.terms.minSlots
        show satAdd s.spec.slot s.spec.terms.minSlots ≤ slot
        omega
      · show step s.spec.price (nv * s.spec.terms.unit) s.spec.terms.maxMove = some (nv * s.spec.terms.unit)
        rw [hval]; exact hstep

end PercOracle
