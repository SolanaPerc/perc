import PercOracle.Words
/-!
# perc-feed: the coin-price account

A model of `post` (instruction 1) in `programs/perc-feed/src/lib.rs`, checks in the source's order. Accounts and
signatures are booleans, as in `Metric.lean`.

This program has **no step and no wait**. That is stated as a theorem (`feed_has_no_movement_limit`) so that
nothing proved about `perc-metric` is read as applying here.
-/
namespace PercOracle.Coin

open PercOracle

/-- Bytes 8..32 of the 32-byte account. -/
structure Feed where
  price : Nat
  conf : Nat
  slot : Nat
deriving DecidableEq, Repr

inductive Err | notPoster | badFeed | badPrice
deriving DecidableEq, Repr

/-- `poster`: signed and is the fixed `POSTER`. `owned`: owner and size checks. `magic`: the account starts with
    "FEED" (checked after the price). `slot` is the clock's. -/
structure Post where
  poster : Bool
  owned : Bool
  magic : Bool
  price : Nat
  conf : Nat
  slot : Nat
deriving DecidableEq, Repr

def postErr (i : Post) : Option Err :=
  if i.poster = false then some .notPoster
  else if i.owned = false then some .badFeed
  else if i.price = 0 ∨ MAX_PRICE < i.price ∨ i.price < i.conf then some .badPrice
  else if i.magic = false then some .badFeed
  else none

def post (_ : Feed) (i : Post) : Except Err Feed :=
  match postErr i with
  | some e => .error e
  | none => .ok { price := i.price, conf := i.conf, slot := i.slot }

def apply (f : Feed) (i : Post) : Feed :=
  match post f i with
  | .ok f' => f'
  | .error _ => f

theorem accepted_iff (i : Post) :
    postErr i = none ↔ i.poster = true ∧ i.owned = true ∧ i.magic = true ∧ 0 < i.price ∧ i.price ≤ MAX_PRICE ∧ i.conf ≤ i.price := by
  unfold postErr
  constructor
  · intro h
    split at h; · cases h
    split at h; · cases h
    split at h; · cases h
    split at h; · cases h
    rename_i h1 h2 h3 h4
    exact ⟨by simpa using h1, by simpa using h2, by simpa using h4, by omega, by omega, by omega⟩
  · rintro ⟨h1, h2, h3, h4, h5, h6⟩
    split; · simp_all
    split; · simp_all
    split; · omega
    split; · simp_all
    rfl

theorem post_ok_iff (f f' : Feed) (i : Post) :
    post f i = .ok f' ↔ postErr i = none ∧ f' = { price := i.price, conf := i.conf, slot := i.slot } := by
  unfold post; split
  · rename_i e h; simp [h]
  · rename_i h; simp [h]; exact eq_comm

/-- **Bounds.** An accepted post writes a price above zero and at most `MAX_PRICE`, a confidence no larger than
    the price, and the clock's slot. -/
theorem feed_price_in_bounds (f f' : Feed) (i : Post) (h : post f i = .ok f') :
    0 < f'.price ∧ f'.price ≤ MAX_PRICE ∧ f'.conf ≤ f'.price ∧ f'.slot = i.slot ∧ f'.price < U64 := by
  obtain ⟨he, rfl⟩ := (post_ok_iff _ _ _).1 h
  obtain ⟨-, -, -, h1, h2, h3⟩ := (accepted_iff _).1 he
  refine ⟨h1, h2, h3, rfl, ?_⟩
  simp only [MAX_PRICE, U64] at *; omega

/-- **Authorized publication.** Only a post with the poster flag is accepted. -/
theorem feed_requires_poster (f f' : Feed) (i : Post) (h : post f i = .ok f') : i.poster = true :=
  ((accepted_iff _).1 ((post_ok_iff _ _ _).1 h).1).1

/-- **Refusals change nothing** (in the model; on Solana, the runtime's atomicity). -/
theorem feed_rejected_keeps_state (f : Feed) (i : Post) (e : Err) (h : post f i = .error e) : apply f i = f := by
  unfold apply; rw [h]

/-- **What this program does not limit.** Whatever the account holds, the poster's post of any price from one
    to `MAX_PRICE` is accepted in a single instruction. There is no step and no wait: the key decides the price. -/
theorem feed_has_no_movement_limit (f : Feed) (price slot : Nat) (h0 : 0 < price) (hmax : price ≤ MAX_PRICE) :
    post f { poster := true, owned := true, magic := true, price, conf := 0, slot } = .ok { price, conf := 0, slot } := by
  apply (post_ok_iff _ _ _).2
  exact ⟨(accepted_iff _).2 ⟨rfl, rfl, rfl, h0, hmax, Nat.zero_le _⟩, rfl⟩

end PercOracle.Coin
