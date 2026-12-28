import LeanSVM.Verify.PromiseSyntax
import PercChain.DecideAudit
import PercChain.PoolsProgram

/-!
# Op 29: decide a proposal whose prices come from pools. What is promised

This is the page to read. The proofs are in `PoolsDecideProofs.lean`. They are about the instruction as the program
`PercChain.Pools.dispatch` runs it: who can send it, and what it does to the accounts.

Nothing here says anything about the other handlers of that program (opening, trading, reading the pools, paying
out), which have no proofs about accounts. In particular it is NOT proved here that `Book.passMark`, `Book.seen`,
`Book.benchLast`, `Book.benchAcc`, `Book.marginBps`, `Book.minBurn` and `Book.passBurned` hold what `Pools.lean` means them to hold. The promise is: given the book as it
stands, the decision is `PercGov.M64.decidePaid`, and nothing else is touched.
-/
set_option autoImplicit false

namespace PercChain.Audit
open LeanSVM LeanSVM.Verify PercChain

svm_call PoolDecide accounts PercChain.PoolDecide entry PercChain.Pools.dispatch opcode 29
  records proposal : Proposal, decision : Decision, realm : Realm, book : Book

/-- The rule a proposal with pools is decided with: the margin its book was opened with, the rest of its realm. -/
def poolRuleOf (r : Realm) (b : Book) : PercGov.Rule64 :=
  { marginBps := b.marginBps, minSlots := r.minSlots, step := r.step }

structure PoolDecide.Allowed (d : PoolDecide) : Prop where
  accounts : d.metas.length = 4 ∧ d.Distinct
  /-- An open proposal of this realm. -/
  proposal : d.proposal.writable ∧ IsRecord d.proposal.old d.pid Proposal.size PROP_MAGIC ∧
    d.proposal.before.realm = d.realm.key ∧ d.proposal.before.passed = 0
  /-- The decision record of this proposal. -/
  decision : d.decision.writable ∧ IsRecord d.decision.old d.pid Decision.size DECISION_MAGIC ∧
    d.decision.before.proposal = d.proposal.key
  realm : IsRecord d.realm.old d.pid Realm.size REALM_MAGIC
  /-- The book of this proposal. -/
  book : IsRecord d.book.old d.pid Book.size BOOK_MAGIC ∧ d.book.before.proposal = d.proposal.key
  /-- The book wrote its prices down at or after the end of the period. -/
  closed : d.proposal.before.votingEndSlot ≤ d.book.before.seen

/-- 1. A proposal with pools can be decided exactly when this holds. Nobody signs. A decided proposal is not open,
so it cannot be decided again. -/
def PoolDecide.WhoCan : Prop := ∀ d : PoolDecide, d.ok ↔ d.Allowed

/-- The decision of op 29: `decidePaid` of the 64-bit rules, with the book's margin, rebased opening price, close
and fees. -/
def PoolDecide.next (d : PoolDecide) : PercGov.M64 :=
  (stateOf d.proposal.before d.decision.before).decidePaid (poolRuleOf d.realm.before d.book.before)
    d.book.before.benchLast d.book.before.benchAcc d.book.before.passMark d.book.before.minBurn
    d.book.before.passBurned

/-- 2. The proposal is marked as passed (1) or failed (3), and the decision record gets the final readings. Nothing
else changes, also not in the proposal, not the book, not the realm, and no other program is called. -/
def PoolDecide.Effect : Prop := ∀ d : PoolDecide, d.ok →
  d.proposal.after = { d.proposal.before with passed := d.next.passed } ∧
  d.decision.after = withReadings d.decision.before d.next ∧
  (d.next.passed = 1 ∨ d.next.passed = 3) ∧
  d.proposal.OnlyDataChanges ∧ d.decision.OnlyDataChanges ∧
  d.OnlyChanges [d.proposal.key, d.decision.key] ∧ d.calls = []

/-- The readings the decision is taken on: the stored ones, with the last stretch of the period counted. -/
def PoolDecide.final (d : PoolDecide) : PercGov.M64 :=
  (stateOf d.proposal.before d.decision.before).observe (poolRuleOf d.realm.before d.book.before)
    d.proposal.before.votingEndSlot d.decision.before.passLast d.decision.before.failLast

/-- 3. "Passed" is written only when all four tests hold: the pass average beats the fail average, the pass average
stands above the average rebased opening price, and the pass pool's close stands above the last rebased opening
price, each by the book's margin; and the fees the book counts on the pass side reach its minimum. -/
def PoolDecide.Earned : Prop := ∀ d : PoolDecide, d.ok → d.proposal.after.passed = 1 →
  PercGov.passes64 (poolRuleOf d.realm.before d.book.before) d.final = true ∧
  PercGov.earnedBy64 (poolRuleOf d.realm.before d.book.before)
    (d.book.before.benchAcc + d.book.before.benchLast * (d.final.slots - d.decision.before.slots)) d.final = true ∧
  PercGov.held64 (poolRuleOf d.realm.before d.book.before) d.book.before.benchLast d.book.before.passMark = true ∧
  PercGov.paid64 d.book.before.minBurn d.book.before.passBurned = true

def PoolDecidePromises : Prop := PoolDecide.WhoCan ∧ PoolDecide.Effect ∧ PoolDecide.Earned

end PercChain.Audit
