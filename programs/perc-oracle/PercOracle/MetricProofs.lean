import PercOracle.Metric
/-!
# perc-metric: what the transition rules guarantee

Every theorem is about the definitions in `Metric.lean`. See that file for what the model leaves out.

Two exceptions to the movement rules are part of the program and are stated as theorems, not hidden:
the **first post** of a feed is bound by neither the step nor the wait (`first_post_is_free`), and a post of
the **unchanged price** is accepted at any time and may replace the stored evidence hash
(`refresh_always_accepted`, `refresh_may_replace_evidence`).
-/
namespace PercOracle

/-- A state whose words fit `u64` and whose record of the last post agrees with itself. -/
structure Valid (s : State) : Prop where
  terms : s.spec.terms.ok
  minSlots_lt : s.spec.terms.minSlots < U64
  slot_lt : s.spec.slot < U64
  posts_lt : s.spec.posts < U64
  value_lt : s.spec.value < U64
  fresh : s.spec.posts = 0 → s.spec.price = 0 ∧ s.feed.price = 0
  posted : 0 < s.spec.posts →
    0 < s.spec.price ∧ s.spec.price ≤ MAX_PRICE ∧ s.spec.price = s.spec.value * s.spec.terms.unit ∧
    s.feed.price = s.spec.price ∧ s.feed.conf = 1 ∧ s.spec.slot ≤ s.feed.slot

/-- What acceptance means, condition by condition. -/
theorem accepted_iff (s : State) (i : Post) :
    postErr s i = none ↔
      i.poster = true ∧ i.accounts = true ∧ 0 < i.price s ∧ i.price s ≤ MAX_PRICE ∧
      (0 < s.spec.posts → i.price s ≠ s.spec.price →
        satAdd s.spec.slot s.spec.terms.minSlots ≤ i.slot ∧
        step s.spec.price (i.price s) s.spec.terms.maxMove = some (i.price s)) ∧
      s.spec.posts + 1 < U64 := by
  unfold postErr Post.moves
  constructor
  · intro h
    split at h; · cases h
    split at h; · cases h
    split at h; · cases h
    split at h; · cases h
    split at h; · cases h
    split at h; · cases h
    split at h; · cases h
    split at h; · cases h
    rename_i h1 h2 h3 h4 h5 h6 h7 h8
    refine ⟨by simpa using h1, by simpa using h2, by omega, by omega, ?_, by omega⟩
    intro hp hne
    constructor
    · apply Nat.le_of_not_lt; intro hlt; exact h5 ⟨hp, Or.inr hne, hlt⟩
    · apply Classical.byContradiction; intro hs; exact h7 ⟨hp, Or.inr hne, hs⟩
  · rintro ⟨h1, h2, h3, h4, h5, h6⟩
    have hmv : 0 < s.spec.posts → (s.spec.posts = 0 ∨ i.price s ≠ s.spec.price) → i.price s ≠ s.spec.price := by
      intro hp h; cases h with
      | inl h => omega
      | inr h => exact h
    split; · simp_all
    split; · simp_all
    split; · simp only [U64, MAX_PRICE] at *; omega
    split; · omega
    split
    · rename_i h; have := (h5 h.1 (hmv h.1 h.2.1)).1; omega
    split
    · rename_i h; have := (h5 h.1 (hmv h.1 h.2.1)).2; rw [h.2.2] at this; cases this
    split
    · rename_i h; exact absurd (h5 h.1 (hmv h.1 h.2.1)).2 h.2.2
    split; · omega
    rfl

theorem post_ok_iff (s s' : State) (i : Post) :
    post s i = .ok s' ↔ postErr s i = none ∧ s' = postNext s i := by
  unfold post; split
  · rename_i e h; simp [h]
  · rename_i h; simp [h]; exact eq_comm

/-! ## The step, exactly -/

/-- With a step of at most a quarter the truncating cast in `room` truncates nothing. -/
theorem room_exact (last m : Nat) (hl : last < U64) (hm : m ≤ MOVE_CAP) :
    room last m = max (last * m / 10000) 1 := by
  unfold room
  have h : last * m ≤ last * 2500 := Nat.mul_le_mul_left last hm
  have : last * m / 10000 < U64 := by simp only [U64] at *; omega
  rw [Nat.mod_eq_of_lt this]

/-- The room is never more than a quarter of the last price, except that it is always at least one unit. -/
theorem room_le_quarter (last m : Nat) (hl : last < U64) (hm : m ≤ MOVE_CAP) :
    room last m ≤ max (last / 4) 1 := by
  rw [room_exact last m hl hm]
  have h : last * m ≤ last * 2500 := Nat.mul_le_mul_left last hm
  simp only [Nat.max_def]; split <;> split <;> omega

/-- From a price of at least one, the subtraction in `step` cannot underflow: `step` never panics. -/
theorem step_no_panic (last target m : Nat) (h0 : 0 < last) (hl : last < U64) (hm : m ≤ MOVE_CAP) :
    step last target m ≠ none := by
  have hr := room_le_quarter last m hl hm
  unfold step; split
  · simp
  · split
    · simp
    · rename_i h; simp only [Nat.max_def] at hr; split at hr <;> omega

/-- The exact acceptance rule, integer rounding included: a price `p` passes `step(last, p, m) == p` exactly
    when it is within `max(floor(last * m / 10000), 1)` of `last`. -/
theorem step_accepts_iff (last p m : Nat) (h0 : 0 < last) (hl : last < U64) (hp : p < U64) (hm : m ≤ MOVE_CAP) :
    step last p m = some p ↔ p ≤ last + max (last * m / 10000) 1 ∧ last ≤ p + max (last * m / 10000) 1 := by
  have hr := room_exact last m hl hm
  have hq := room_le_quarter last m hl hm
  rw [hr] at hq
  unfold step
  rw [hr]
  generalize max (last * m / 10000) 1 = r at *
  have hrl : r ≤ last := by simp only [Nat.max_def] at hq; split at hq <;> omega
  split
  · rename_i hgt
    simp only [Option.some.injEq]
    unfold satAdd; split
    · simp only [Nat.min_def]; split <;> omega
    · simp only [Nat.min_def, U64] at *; split <;> omega
  · simp only [Option.some.injEq, Nat.max_def]; split <;> omega

/-! ## One accepted post -/

/-- **Bounds.** An accepted post writes a price above zero and at most `MAX_PRICE`, the same in both accounts,
    equal to `value * unit` with no wrap, confidence one, and the clock's slot. -/
theorem post_price_in_bounds (s s' : State) (i : Post) (h : post s i = .ok s') :
    0 < s'.feed.price ∧ s'.feed.price ≤ MAX_PRICE ∧ s'.spec.price = s'.feed.price ∧
    s'.feed.price = i.value * s.spec.terms.unit ∧ s'.feed.conf = 1 ∧ s'.feed.slot = i.slot := by
  obtain ⟨he, rfl⟩ := (post_ok_iff _ _ _).1 h
  obtain ⟨-, -, h3, h4, -, -⟩ := (accepted_iff _ _).1 he
  exact ⟨h3, h4, rfl, rfl, rfl, rfl⟩

/-- **Authorized publication.** No post is accepted unless the poster flag is set. In the program that flag is
    "the first account signed and is the fixed `POSTER` key". -/
theorem post_requires_poster (s s' : State) (i : Post) (h : post s i = .ok s') : i.poster = true :=
  ((accepted_iff _ _).1 ((post_ok_iff _ _ _).1 h).1).1

/-- A post that is not the poster's is refused with `notPoster`, whatever else it carries. -/
theorem stranger_refused (s : State) (i : Post) (h : i.poster = false) : post s i = .error .notPoster := by
  unfold post postErr; simp [h]

/-- **Terms never change.** A post keeps the feed's name, definition hash, unit, step and wait. -/
theorem post_keeps_terms (s s' : State) (i : Post) (h : post s i = .ok s') :
    s'.spec.terms = s.spec.terms ∧ s'.spec.id = s.spec.id ∧ s'.spec.definition = s.spec.definition := by
  obtain ⟨-, rfl⟩ := (post_ok_iff _ _ _).1 h
  exact ⟨rfl, rfl, rfl⟩

/-- **Step.** After the first post, an accepted post that changes the price moves it by at most
    `max(floor(last * max_move / 10000), 1)`, in either direction. -/
theorem post_move_within_step (s s' : State) (i : Post) (v : Valid s) (h : post s i = .ok s')
    (hp : 0 < s.spec.posts) (hne : s'.spec.price ≠ s.spec.price) :
    s'.spec.price ≤ s.spec.price + max (s.spec.price * s.spec.terms.maxMove / 10000) 1 ∧
    s.spec.price ≤ s'.spec.price + max (s.spec.price * s.spec.terms.maxMove / 10000) 1 := by
  obtain ⟨he, rfl⟩ := (post_ok_iff _ _ _).1 h
  obtain ⟨-, -, -, h4, h5, -⟩ := (accepted_iff _ _).1 he
  obtain ⟨hpos, hmax, -⟩ := v.posted hp
  have hm := v.terms.2.2.2.1
  have hstep := (h5 hp hne).2
  have h4' : (postNext s i).spec.price ≤ MAX_PRICE := h4
  exact (step_accepts_iff _ _ _ hpos (by simp only [MAX_PRICE, U64] at *; omega)
    (by simp only [MAX_PRICE, U64] at *; omega) hm).1 hstep

/-- A changed price is within a quarter of the last one, or one unit, whatever the feed's terms. -/
theorem post_move_within_quarter (s s' : State) (i : Post) (v : Valid s) (h : post s i = .ok s')
    (hp : 0 < s.spec.posts) (hne : s'.spec.price ≠ s.spec.price) :
    s'.spec.price ≤ s.spec.price + max (s.spec.price / 4) 1 ∧
    s.spec.price ≤ s'.spec.price + max (s.spec.price / 4) 1 := by
  have h1 := post_move_within_step s s' i v h hp hne
  have hm := v.terms.2.2.2.1
  have h2 : s.spec.price * s.spec.terms.maxMove ≤ s.spec.price * 2500 := Nat.mul_le_mul_left _ hm
  simp only [Nat.max_def] at *
  split at h1 <;> split <;> omega

/-- **Wait.** After the first post, an accepted post that changes the price comes no sooner than
    `last_slot.saturating_add(min_slots)`. -/
theorem post_wait_respected (s s' : State) (i : Post) (h : post s i = .ok s')
    (hp : 0 < s.spec.posts) (hne : s'.spec.price ≠ s.spec.price) :
    satAdd s.spec.slot s.spec.terms.minSlots ≤ i.slot := by
  obtain ⟨he, rfl⟩ := (post_ok_iff _ _ _).1 h
  exact ((((accepted_iff _ _).1 he).2.2.2.2.1) hp hne).1

/-- The same without saturation: when `last_slot + min_slots` fits a `u64`, the post's slot is at least that. -/
theorem post_wait_exact (s s' : State) (i : Post) (h : post s i = .ok s')
    (hp : 0 < s.spec.posts) (hne : s'.spec.price ≠ s.spec.price)
    (hfit : s.spec.slot + s.spec.terms.minSlots < U64) :
    s.spec.slot + s.spec.terms.minSlots ≤ i.slot := by
  have := post_wait_respected s s' i h hp hne
  rwa [satAdd_eq _ _ hfit] at this

/-- **A refresh keeps the movement slot.** An accepted post of the unchanged price leaves the price, the value
    and the slot of the last move as they were, and renews only the feed's own slot. -/
theorem refresh_keeps_move_slot (s s' : State) (i : Post) (v : Valid s) (h : post s i = .ok s')
    (hp : 0 < s.spec.posts) (heq : s'.spec.price = s.spec.price) :
    s'.spec.slot = s.spec.slot ∧ s'.spec.value = s.spec.value ∧ s'.feed.price = s.feed.price ∧
    s'.feed.slot = i.slot := by
  obtain ⟨-, rfl⟩ := (post_ok_iff _ _ _).1 h
  obtain ⟨-, -, hval, hfeed, -, -⟩ := v.posted hp
  have hu := v.terms.1
  have hprice : i.price s = s.spec.price := heq
  refine ⟨?_, ?_, ?_, rfl⟩
  · show (if i.moves s then i.slot else s.spec.slot) = s.spec.slot
    have : ¬ i.moves s := by unfold Post.moves; omega
    simp [this]
  · show i.value = s.spec.value
    have : i.value * s.spec.terms.unit = s.spec.value * s.spec.terms.unit := by
      unfold Post.price at hprice; omega
    exact Nat.eq_of_mul_eq_mul_right hu this
  · show i.price s = s.feed.price
    omega

/-- **Exception: a refresh is never refused for the wait or the step.** The poster can post the unchanged
    value again at any slot. -/
theorem refresh_always_accepted (s : State) (v : Valid s) (hp : 0 < s.spec.posts)
    (hroom : s.spec.posts + 1 < U64) (evidence slot : Nat) :
    ∃ s', post s { poster := true, accounts := true, value := s.spec.value, evidence, slot } = .ok s' := by
  obtain ⟨hpos, hmax, hval, -⟩ := v.posted hp
  refine ⟨_, (post_ok_iff _ _ _).2 ⟨(accepted_iff _ _).2 ⟨rfl, rfl, ?_, ?_, ?_, hroom⟩, rfl⟩⟩
  · show 0 < s.spec.value * s.spec.terms.unit; omega
  · show s.spec.value * s.spec.terms.unit ≤ MAX_PRICE; omega
  · intro _ hne; exact absurd hval.symm hne

/-- **Exception: a refresh may replace the stored evidence hash.** The hash kept beside a price is whatever
    the latest accepted post carried, including a refresh; the program does not tie it to the post that moved
    the price. -/
theorem refresh_may_replace_evidence (s s' : State) (i : Post) (h : post s i = .ok s') :
    s'.spec.evidence = i.evidence ∧ s'.spec.posts = s.spec.posts + 1 := by
  obtain ⟨-, rfl⟩ := (post_ok_iff _ _ _).1 h
  exact ⟨rfl, rfl⟩

/-- **Exception: the first post is free.** On a feed with no post, the poster's post of any value whose price
    is above zero and at most `MAX_PRICE` is accepted at any slot, however far from anything. -/
theorem first_post_is_free (s : State) (hp : s.spec.posts = 0) (value evidence slot : Nat)
    (h0 : 0 < value * s.spec.terms.unit) (hmax : value * s.spec.terms.unit ≤ MAX_PRICE) :
    ∃ s', post s { poster := true, accounts := true, value, evidence, slot } = .ok s' ∧ s'.spec.slot = slot := by
  refine ⟨_, (post_ok_iff _ _ _).2 ⟨(accepted_iff _ _).2 ⟨rfl, rfl, h0, hmax, ?_, ?_⟩, rfl⟩, ?_⟩
  · intro h; omega
  · rw [hp]; decide
  · show (if _ then slot else s.spec.slot) = slot
    have : Post.moves s { poster := true, accounts := true, value, evidence, slot } := Or.inl hp
    simp [this]

/-- **Refusals change nothing.** In the model a refused post leaves the state as it was. On Solana this is the
    runtime discarding an aborted instruction's writes. -/
theorem rejected_keeps_state (s : State) (i : Post) (e : Err) (h : post s i = .error e) : apply s i = s := by
  unfold apply; rw [h]

/-- A post from anyone but the poster changes nothing. -/
theorem stranger_changes_nothing (s : State) (i : Post) (h : i.poster = false) : apply s i = s :=
  rejected_keeps_state s i _ (stranger_refused s i h)

/-! ## Words -/

/-- **No wrap.** From a valid state, with inputs that are `u64` words and a clock that has not gone back
    (the runtime's, assumed), an accepted post leaves a valid state: every stored word fits a `u64` and the
    record agrees with itself. -/
theorem post_keeps_valid (s s' : State) (i : Post) (v : Valid s) (hslot : i.slot < U64) (hval : i.value < U64)
    (hclock : s.feed.slot ≤ i.slot) (h : post s i = .ok s') : Valid s' := by
  obtain ⟨he, rfl⟩ := (post_ok_iff _ _ _).1 h
  obtain ⟨-, -, h3, h4, -, h6⟩ := (accepted_iff _ _).1 he
  refine ⟨v.terms, v.minSlots_lt, ?_, h6, hval, ?_, ?_⟩
  · show (if i.moves s then i.slot else s.spec.slot) < U64
    split
    · exact hslot
    · exact v.slot_lt
  · intro h; exact absurd h (Nat.succ_ne_zero _)
  · intro _
    refine ⟨h3, h4, rfl, rfl, rfl, ?_⟩
    show (if i.moves s then i.slot else s.spec.slot) ≤ i.slot
    split
    · exact Nat.le_refl _
    · rename_i hm
      have hp : 0 < s.spec.posts := Nat.pos_of_ne_zero fun h0 => hm (Or.inl h0)
      have := (v.posted hp).2.2.2.2.2
      omega

/-- An opened feed is valid, has its terms inside the program's limits and has no price. -/
theorem open_valid (id definition : Nat) (t : Terms) (s : State) (hw : t.minSlots < U64)
    (h : openFeed false id definition t = .ok s) : Valid s ∧ s.spec.terms = t ∧ s.spec.posts = 0 := by
  unfold openFeed at h
  split at h
  · cases h
  · rename_i ht
    have ht : t.ok := Classical.byContradiction ht
    simp at h; subst h
    exact ⟨⟨ht, hw, show 0 < U64 by decide, show 0 < U64 by decide, show 0 < U64 by decide, fun _ => ⟨rfl, rfl⟩, fun h => absurd h (Nat.lt_irrefl 0)⟩, rfl, rfl⟩

/-- Terms outside the limits open nothing, and an open feed cannot be opened again. -/
theorem open_refuses (existing : Bool) (id definition : Nat) (t : Terms) (h : ¬ t.ok ∨ existing = true) :
    ∃ e, openFeed existing id definition t = .error e := by
  unfold openFeed
  split
  · exact ⟨_, rfl⟩
  · cases h with
    | inl h => contradiction
    | inr h => simp [h]

/-- No intermediate value of an accepted post wraps: the price product fits a `u64`, the `u128` product in
    `step` fits a `u128`, its quotient fits a `u64`, and the post counter fits a `u64`. -/
theorem post_arithmetic_fits (s s' : State) (i : Post) (v : Valid s) (h : post s i = .ok s') :
    i.value * s.spec.terms.unit < U64 ∧ s.spec.price * s.spec.terms.maxMove < U128 ∧
    s.spec.price * s.spec.terms.maxMove / 10000 < U64 ∧ s.spec.posts + 1 < U64 := by
  obtain ⟨he, rfl⟩ := (post_ok_iff _ _ _).1 h
  obtain ⟨-, -, -, h4, -, h6⟩ := (accepted_iff _ _).1 he
  have hm := v.terms.2.2.2.1
  have hprice : s.spec.price ≤ MAX_PRICE := by
    rcases Nat.eq_zero_or_pos s.spec.posts with h0 | hp
    · rw [(v.fresh h0).1]; decide
    · exact (v.posted hp).2.1
  have h2 : s.spec.price * s.spec.terms.maxMove ≤ MAX_PRICE * MOVE_CAP := Nat.mul_le_mul hprice hm
  have h4' : i.value * s.spec.terms.unit ≤ MAX_PRICE := h4
  simp only [MAX_PRICE, MOVE_CAP, U64, U128] at *
  refine ⟨by omega, by omega, by omega, h6⟩

/-! ## Two posts -/

/-- **Two moves are a wait apart.** If a post moves the price and a later post moves it again, the second
    comes at least `min_slots` after the first (when that sum fits a `u64`). -/
theorem moves_are_spaced (s s1 s2 : State) (i j : Post) (h1 : post s i = .ok s1) (h2 : post s1 j = .ok s2)
    (hmoved : s.spec.posts = 0 ∨ s1.spec.price ≠ s.spec.price) (hne : s2.spec.price ≠ s1.spec.price)
    (hfit : i.slot + s.spec.terms.minSlots < U64) :
    i.slot + s.spec.terms.minSlots ≤ j.slot := by
  obtain ⟨-, rfl⟩ := (post_ok_iff _ _ _).1 h1
  have hp : 0 < (postNext s i).spec.posts := Nat.succ_pos _
  have hslot : (postNext s i).spec.slot = i.slot := by
    show (if i.moves s then i.slot else s.spec.slot) = i.slot
    have : i.moves s := hmoved
    simp [this]
  have := post_wait_exact _ _ j h2 hp hne (by rw [hslot]; exact hfit)
  rwa [hslot] at this

/-- Any run of accepted posts from a valid state, under a clock that does not go back, stays valid and keeps
    its terms. -/
theorem run_keeps_valid (s : State) (v : Valid s) (is : List Post) :
    ∀ s', (is.foldlM (fun acc i => if i.slot < U64 ∧ i.value < U64 ∧ acc.feed.slot ≤ i.slot then post acc i else .error .panic) s) = .ok s' →
      Valid s' ∧ s'.spec.terms = s.spec.terms ∧ s'.spec.id = s.spec.id := by
  induction is generalizing s with
  | nil => intro s' h; cases h; exact ⟨v, rfl, rfl⟩
  | cons i rest ih =>
    intro s' h
    simp only [List.foldlM_cons, bind, Except.bind] at h
    split at h
    · cases h
    · rename_i s1 hs1
      split at hs1
      · rename_i hc
        have v1 := post_keeps_valid s s1 i v hc.1 hc.2.1 hc.2.2 hs1
        have k := post_keeps_terms s s1 i hs1
        obtain ⟨a, b, c⟩ := ih s1 v1 s' h
        exact ⟨a, b.trans k.1, c.trans k.2.1⟩
      · cases hs1

end PercOracle
