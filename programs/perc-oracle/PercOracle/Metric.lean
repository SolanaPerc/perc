import PercOracle.Words
/-!
# perc-metric: the transition rules, as the Rust source writes them

A model of `programs/perc-metric/src/lib.rs`: `step`, `open` (instruction 0) and `post` (instruction 1), with
the checks in the order the source makes them.

What the model leaves out, on purpose and by name:

* **Accounts.** Owner, size, magic and derived-address checks are one boolean, `Post.accounts`. The model does
  not contain SHA-256 or program-derived addresses, so "a feed's address fixes its terms" is not a theorem here.
* **Signatures.** `Post.poster` stands for `poster.is_signer && *poster.key == POSTER`. That a set signer flag
  means a valid signature is the Solana runtime's rule, not this program's.
* **Atomicity.** A refused instruction returns no state here. On Solana the runtime discards an aborted
  instruction's writes; the program relies on that for the one refusal that comes after its first write
  (the post counter overflowing, unreachable in practice).
* **The compiled bytes.** These are definitions in Lean, written by reading the Rust. Nothing here is a
  statement about the program at `2eeN…uj7z`; `vectors/` and the runner compare the two on generated inputs.
-/
namespace PercOracle

/-- `room` in `step`: `(((last as u128 * max_move_bps as u128) / 10_000) as u64).max(1)`. The `% U64` is the
    truncating cast. -/
def room (last m : Nat) : Nat := max ((last * m / 10000) % U64) 1

/-- `step(last, target, max_move_bps)`. `none` is the panic of `last - room` (the release profile keeps
    overflow checks on). -/
def step (last target m : Nat) : Option Nat :=
  if target > last then some (min target (satAdd last (room last m)))
  else if room last m ≤ last then some (max target (last - room last m))
  else none

/-- A feed's fixed terms (`unit`, `max_move_bps`, `min_slots`). -/
structure Terms where
  unit : Nat
  maxMove : Nat
  minSlots : Nat
deriving DecidableEq, Repr

/-- The check `open` makes on terms. -/
def Terms.ok (t : Terms) : Prop :=
  0 < t.unit ∧ t.unit ≤ MAX_PRICE ∧ 0 < t.maxMove ∧ t.maxMove ≤ MOVE_CAP ∧ 0 < t.minSlots

instance (t : Terms) : Decidable t.ok := by unfold Terms.ok; exact inferInstance

/-- The 160-byte spec account. `id` and `definition` are the two hashes, opaque here. -/
structure Spec where
  id : Nat
  definition : Nat
  terms : Terms
  price : Nat
  slot : Nat
  posts : Nat
  value : Nat
  evidence : Nat
deriving DecidableEq, Repr

/-- The 32-byte account the engine reads. -/
structure Feed where
  price : Nat
  conf : Nat
  slot : Nat
deriving DecidableEq, Repr

structure State where
  spec : Spec
  feed : Feed
deriving DecidableEq, Repr

/-- Why an instruction is refused. `panic` is an arithmetic overflow abort. -/
inductive Err
  | notPoster | badFeed | badValue | alreadyOpen | badTerms | tooFar | tooSoon | panic
deriving DecidableEq, Repr

/-- Instruction 0, after its signer, system-program and address checks. `existing` is whether the accounts
    are already this program's. A new feed has no price and no post. -/
def openFeed (existing : Bool) (id definition : Nat) (t : Terms) : Except Err State :=
  if ¬ t.ok then .error .badTerms
  else if existing then .error .alreadyOpen
  else .ok { spec := { id, definition, terms := t, price := 0, slot := 0, posts := 0, value := 0, evidence := 0 },
             feed := { price := 0, conf := 0, slot := 0 } }

/-- The inputs of instruction 1. `slot` is `Clock::get()?.slot`, never caller-supplied. -/
structure Post where
  poster : Bool
  accounts : Bool
  value : Nat
  evidence : Nat
  slot : Nat
deriving DecidableEq, Repr

/-- `value.checked_mul(unit)`. -/
def Post.price (s : State) (i : Post) : Nat := i.value * s.spec.terms.unit

/-- `let moves = posts == 0 || price != last;` -/
def Post.moves (s : State) (i : Post) : Prop := s.spec.posts = 0 ∨ i.price s ≠ s.spec.price

instance (s : State) (i : Post) : Decidable (i.moves s) := by unfold Post.moves; exact inferInstance

/-- The first refusal `post` reaches, in the source's order, or `none` when it accepts. -/
def postErr (s : State) (i : Post) : Option Err :=
  if i.poster = false then some .notPoster
  else if i.accounts = false then some .badFeed
  else if U64 ≤ i.price s then some .badValue
  else if i.price s = 0 ∨ MAX_PRICE < i.price s then some .badValue
  else if 0 < s.spec.posts ∧ i.moves s ∧ i.slot < satAdd s.spec.slot s.spec.terms.minSlots then some .tooSoon
  else if 0 < s.spec.posts ∧ i.moves s ∧ step s.spec.price (i.price s) s.spec.terms.maxMove = none then some .panic
  else if 0 < s.spec.posts ∧ i.moves s ∧ step s.spec.price (i.price s) s.spec.terms.maxMove ≠ some (i.price s) then some .tooFar
  else if U64 ≤ s.spec.posts + 1 then some .panic
  else none

/-- What an accepted post writes. -/
def postNext (s : State) (i : Post) : State :=
  { spec := { s.spec with
      price := i.price s
      slot := if i.moves s then i.slot else s.spec.slot
      posts := s.spec.posts + 1
      value := i.value
      evidence := i.evidence }
    feed := { price := i.price s, conf := 1, slot := i.slot } }

/-- Instruction 1. -/
def post (s : State) (i : Post) : Except Err State :=
  match postErr s i with
  | some e => .error e
  | none => .ok (postNext s i)

/-- The state after an instruction, accepted or not: a refusal changes nothing. -/
def apply (s : State) (i : Post) : State :=
  match post s i with
  | .ok s' => s'
  | .error _ => s

end PercOracle
