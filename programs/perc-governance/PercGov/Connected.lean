import PercGov.Conditional
import PercGov.ConditionalMark
import PercGov.PercolatorPrice

/-!
# The two markets, the price reader and the decision, joined

A proposal is tied to one pair: a vault, and two Lean Percolator markets, one for each side. This file says how the
three parts meet.

* Reading: governance takes a price only when BOTH markets of the pair are admitted by the reader of
  `PercolatorPrice.lean` in the same slot. Then the proposal takes exactly their two marks. Otherwise nothing changes.
* Deciding: `Proposal.finalize`, as before.
* Settling: the pair takes its outcome from the decided proposal and from nothing else.

What is NOT here: that the bytes of an account are the `Header` given to the reader, and that the mark in a market
account is the mark of `ConditionalMark.lean`. Those are the Solana program's part.
-/
set_option autoImplicit false

namespace PercGov.Connected
open PercolatorPrice Conditional

/-- The two markets of one proposal, as the reader has to find them. -/
structure Pairing where
  pass : Binding
  fail : Binding
deriving DecidableEq

/-- Both markets are different accounts of the same program, the same exchange and the same price key, and are read
with the same age limit. -/
def Pairing.Ok (b : Pairing) : Prop :=
  b.pass.market ≠ b.fail.market ∧ b.pass.program = b.fail.program ∧ b.pass.dex = b.fail.dex ∧
  b.pass.oracle = b.fail.oracle ∧ b.pass.maxAge = b.fail.maxAge

/-- One reading of both markets. `none`: refused, nothing is counted. -/
def observeMarkets (p : Proposal) (r : Rule) (b : Pairing) (pass fail : Header) (now : Nat) : Option Proposal :=
  match read b.pass pass now, read b.fail fail now with
  | some a, some c => some (p.observe r now a c)
  | _, _ => none

/-- J1. A reading is counted exactly when both markets are admitted, and then the proposal takes their two marks,
unchanged. -/
theorem reading_exact (p q : Proposal) (r : Rule) (b : Pairing) (pass fail : Header) (now : Nat) :
    observeMarkets p r b pass fail now = some q ↔
      Admissible b.pass pass now ∧ Admissible b.fail fail now ∧ q = p.observe r now pass.mark fail.mark := by
  unfold observeMarkets PercolatorPrice.read
  by_cases a : Admissible b.pass pass now <;> by_cases c : Admissible b.fail fail now <;> simp [a, c, eq_comm]

/-- J2. One market that is not admitted is enough to refuse the reading: no price of one side alone is counted. -/
theorem one_bad_market_refuses (p : Proposal) (r : Rule) (b : Pairing) (pass fail : Header) (now : Nat)
    (bad : ¬ Admissible b.pass pass now ∨ ¬ Admissible b.fail fail now) : observeMarkets p r b pass fail now = none := by
  unfold observeMarkets PercolatorPrice.read
  rcases bad with a | c
  · simp [a]
  · by_cases a : Admissible b.pass pass now <;> simp [a, c]

/-- J3. The two prices of a counted reading come from two different accounts. One market cannot speak for both
sides. -/
theorem two_markets (p q : Proposal) (r : Rule) (b : Pairing) (pass fail : Header) (now : Nat) (ok : b.Ok)
    (h : observeMarkets p r b pass fail now = some q) : pass.key ≠ fail.key := by
  obtain ⟨a, c, _⟩ := (reading_exact p q r b pass fail now).mp h
  rw [a.1, c.1]; exact ok.1

/-- J4. Both prices of a counted reading are above 0, at most `CAP`, and not older than the age limit. So the 64-bit
program never has to cut a price, and two high prices cannot be cut into a tie. -/
theorem reading_in_range (p q : Proposal) (r : Rule) (b : Pairing) (pass fail : Header) (now : Nat)
    (h : observeMarkets p r b pass fail now = some q) :
    (0 < pass.mark ∧ pass.mark ≤ CAP ∧ now - pass.oracleSlot ≤ b.pass.maxAge) ∧
    (0 < fail.mark ∧ fail.mark ≤ CAP ∧ now - fail.oracleSlot ≤ b.fail.maxAge) := by
  obtain ⟨a, c, _⟩ := (reading_exact p q r b pass fail now).mp h
  exact ⟨⟨a.2.2.2.2.2.2.2.1, a.2.2.2.2.2.2.2.2.1, a.2.2.2.2.2.2.2.2.2.2.2⟩,
    ⟨c.2.2.2.2.2.2.2.1, c.2.2.2.2.2.2.2.2.1, c.2.2.2.2.2.2.2.2.2.2.2⟩⟩

/-- J5. A reading keeps everything of a proposal that the other programs read, and decides nothing. -/
theorem reading_decides_nothing (p q : Proposal) (r : Rule) (b : Pairing) (pass fail : Header) (now : Nat)
    (h : observeMarkets p r b pass fail now = some q) : q.passed = p.passed ∧ q.votingEndSlot = p.votingEndSlot := by
  obtain ⟨_, _, e⟩ := (reading_exact p q r b pass fail now).mp h
  have k := observe_keeps p r now pass.mark fail.mark
  rw [e]; exact ⟨k.1, k.2.2.2.2.2⟩

/-- The pair takes its outcome from the proposal. -/
def settleFrom (pair : Pair) (p : Proposal) : Option Pair := pair.settle p.passed

/-- J6. An open proposal settles nothing. -/
theorem open_settles_nothing (pair : Pair) (p : Proposal) (isOpen : p.passed = OPEN) : settleFrom pair p = none := by
  simp [settleFrom, Pair.settle, isOpen, OPEN, PASSED, FAILED]

/-- J7. Once governance has decided, the pair can be settled, the pass side is paid exactly when the readings say
"passed", and no claim and no money changes by it. -/
theorem settle_follows_decision (pair : Pair) (p q : Proposal) (r : Rule) (now : Nat) (g : Good pair)
    (isOpen : pair.outcome = OPEN) (h : p.finalize r now = some q) :
    ∃ done, settleFrom pair q = some done ∧ Good done ∧ done.vault = pair.vault ∧
      (done.outcome = PASSED ↔ passes r q.pass q.fail = true) ∧
      (∀ o i, done.payout o i = pair.payout o i) := by
  obtain ⟨either, iff, _⟩ := finalize_effect p q r now h
  have ok : pair.settle q.passed = some { pair with outcome := q.passed } := by simp [Pair.settle, isOpen, either]
  obtain ⟨good, out, vault, ps, fl⟩ := good_settle pair _ q.passed g ok
  exact ⟨_, ok, good, vault, by rw [out]; exact iff, fun o i => rfl⟩

/-- J8. A pair is settled once. -/
theorem settled_once (pair done : Pair) (p later : Proposal) (h : settleFrom pair p = some done) :
    settleFrom done later = none := settle_once pair done p.passed later.passed h

/-- J9. A proposal whose markets were never read fails, and then the fail side is the one that is paid: everybody
gets back what they hold there, and what was traded on the pass side counts for nothing. -/
theorem unread_pays_fail_side (pair : Pair) (r : Rule) (id kind target value now period price later : Nat)
    (q : Proposal) (isOpen : pair.outcome = OPEN)
    (h : (Proposal.open id kind target value now period price).finalize r later = some q) :
    ∃ done, settleFrom pair q = some done ∧ done.outcome = FAILED ∧
      ∀ i, done.payout done.outcome i = bal pair.fail i := by
  have failed := untouched_fails r id kind target value now period price later q h
  have ok : pair.settle q.passed = some { pair with outcome := q.passed } := by
    simp [Pair.settle, isOpen, failed]
  refine ⟨_, ok, failed, fun i => ?_⟩
  show bal (Pair.paidSide _ _) i = _
  simp [Pair.paidSide, failed, FAILED, PASSED]

/-- J10. From the decision to the payout: after governance has decided, every account of the pair can be paid its
claim on the side that happened, and the vault holds that money. -/
theorem decided_then_paid (pair : Pair) (p q : Proposal) (r : Rule) (now i : Nat) (g : Good pair)
    (isOpen : pair.outcome = OPEN) (h : p.finalize r now = some q) (hi : i < pair.pass.length) :
    ∃ done paid, settleFrom pair q = some done ∧ done.step (.redeem i) = some paid ∧
      paid.vault + pair.payout q.passed i = pair.vault := by
  obtain ⟨either, _, _⟩ := finalize_effect p q r now h
  have ok : pair.settle q.passed = some { pair with outcome := q.passed } := by simp [Pair.settle, isOpen, either]
  obtain ⟨good, _, _, _, _⟩ := good_settle pair _ q.passed g ok
  have decided : ({ pair with outcome := q.passed } : Pair).outcome ≠ OPEN := by
    show q.passed ≠ OPEN
    rcases either with e | e <;> simp [e, PASSED, FAILED, OPEN]
  obtain ⟨paid, step, money, _⟩ := redeem_works _ i good decided hi
  exact ⟨_, paid, ok, step, money⟩

end PercGov.Connected
