import LeanSVM.Svm.AccountsMacro
import LeanSVM.Verify.DslBranch
import LeanSVM.Verify.DslPubkeyQuery
import LeanSVM.Verify.HandlerForm
import PercChain.Finalize
import PercChain.PoolsLayout
import PercGov.Earned

/-!
# Decide a proposal whose prices come from pools (Op 29)

Written in the checked handler form, like op 5, so that what it does to accounts is proved
(`PoolsDecideAudit.lean`, `PoolsDecideProofs.lean`). It computes `PercGov.M64.decidePaid` (`PercGov/Earned.lean`): the
proposal passes only if

1. the pass average beats the fail average by the margin,
2. the pass average stands above the average rebased opening price by the margin, and
3. the pass pool's own price at the close stands above the last rebased opening price by the margin, and
4. the fees taken on the pass side (`Book.passBurned`) reach the realm's minimum (`Book.minBurn`).

The rebased opening price is the opening price itself, unless the realm names a reference market and its mark fell:
then it is lower by as much (`PercGov.rebase`, written by op 25 into `Book.benchLast` and `Book.benchAcc`).

The margin is the one the book was opened with (the realm's, plus the extra of a thin pool). The close is the price
the book wrote down in a slot at or after the end of the period (`Book.seen`, `Book.passMark`); nobody trades from
that slot on (`Pools.handleSwap`), so it is what the pass pool holds for good. Somebody has to read the pools (op 25)
once the period is over before the proposal can be decided.
-/
set_option autoImplicit false

namespace PercChain
open LeanSVM LeanSVM.Verify LeanSVM.Verify.Query LeanSVM.Verify.VerifiedHandler

/-- What decides a proposal with pools. -/
structure Closed where
  first  : UInt64
  number : UInt64
  state  : PercGov.M64
  rule   : PercGov.Rule64
  /-- The slot the book last wrote its prices down in. -/
  seen   : UInt64
  /-- The opening price as the reference moved it, last and summed over the slots read. -/
  benchLast : UInt64
  benchAcc  : UInt64
  close  : UInt64
  /-- The fees a pass has to have cost, and the fees taken on the pass side. -/
  minBurn : UInt64
  burned  : UInt64

accounts PoolDecide := proposal, decision, realm, book

open PoolDecide in
/-- Op 29. Data: `[29]`. Nobody has to sign. -/
@[inline] def poolDecideHandler (_now : UInt64) : Handler 2 (Fin count) 1 Closed PercGov.M64 where
  targets := DslBranch.vec2 proposal decision
  specs := [
    (proposal, { writable := true, owner := .program, minSize := Proposal.size, exactSize := some Proposal.size
                 tag := some (Proposal.magicOff, PROP_MAGIC), errTag := PErr.badMagic }),
    (decision, { writable := true, owner := .program, minSize := Decision.size, exactSize := some Decision.size
                 tag := some (Decision.magicOff, DECISION_MAGIC), errTag := PErr.badMagic }),
    (realm, { owner := .program, minSize := Realm.size, exactSize := some Realm.size
              tag := some (Realm.magicOff, REALM_MAGIC), errTag := PErr.badMagic }),
    (book, { owner := .program, minSize := Book.size, exactSize := some Book.size
             tag := some (Book.magicOff, BOOK_MAGIC), errTag := PErr.badMagic })]
  distinct := [(proposal, decision)]
  errAlias := PErr.aliased
  read := do
    Query.check (← Query.same (.field proposal Proposal.realmOff) (.account realm)) PErr.realmMismatch
    Query.check (← Query.same (.field decision Decision.proposalOff) (.account proposal)) PErr.wrongDecision
    Query.check (← Query.same (.field book Book.proposalOff) (.account proposal)) PErr.wrongDecision
    Query.check ((← Query.byte proposal Proposal.passedOff) == 0) PErr.notOpen
    return {
      first := ← Query.word proposal Proposal.magicOff
      number := ← Query.word proposal Proposal.proposalIdOff
      state := {
        passed := 0
        endSlot := ← Query.word proposal Proposal.votingEndSlotOff
        seen := ← Query.word decision Decision.seenOff
        slots := ← Query.word decision Decision.slotsOff
        passLast := ← Query.word decision Decision.passLastOff
        passAcc := ← Query.word decision Decision.passAccOff
        failLast := ← Query.word decision Decision.failLastOff
        failAcc := ← Query.word decision Decision.failAccOff }
      rule := {
        marginBps := ← Query.word book Book.marginBpsOff
        minSlots := ← Query.word realm Realm.minSlotsOff
        step := ← Query.word realm Realm.stepOff }
      seen := ← Query.word book Book.seenOff
      benchLast := ← Query.word book Book.benchLastOff
      benchAcc := ← Query.word book Book.benchAccOff
      close := ← Query.word book Book.passMarkOff
      minBurn := ← Query.word book Book.minBurnOff
      burned := ← Query.word book Book.passBurnedOff }
  compute := fun v _slot => do
    Scalar.require (v.state.endSlot <= v.seen) PErr.tooEarly
    return v.state.decidePaid v.rule v.benchLast v.benchAcc v.close v.minBurn v.burned
  fields := fun i v _ out => DslBranch.vec2
    (Writes.put Proposal.magicOff (withPassed v.first out.passed) Writes.nil)
    (Writes.put Decision.seenOff out.seen <|
      Writes.put Decision.slotsOff out.slots <|
      Writes.put Decision.passLastOff out.passLast <|
      Writes.put Decision.passAccOff out.passAcc <|
      Writes.put Decision.failLastOff out.failLast <|
      Writes.put Decision.failAccOff out.failAcc Writes.nil) i
  event := fun v _ out => ⟨29, v.number, out.passed.toUInt64, out.passAcc, out.failAcc⟩

end PercChain
