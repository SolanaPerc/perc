import LeanSVM.Svm.AccountsMacro
import LeanSVM.Verify.DslBranch
import LeanSVM.Verify.DslPubkeyQuery
import LeanSVM.Verify.HandlerForm
import PercChain.Layout
import PercGov.Machine

/-!
# Decide a proposal (Op 5)

Anyone can ask for the decision when the decision period is over; the prices were read before. The handler computes
`PercGov.M64.decided`, the 64-bit form of the rules, and writes it down: `passed` in the proposal, the final readings
in the decision record.
-/
set_option autoImplicit false

namespace PercChain
open LeanSVM LeanSVM.Verify LeanSVM.Verify.Query LeanSVM.Verify.VerifiedHandler

/-- The first eight bytes of a proposal, `word`, with a new `passed`. -/
@[inline] def withPassed (word : UInt64) (passed : UInt8) : UInt64 :=
  (word &&& ~~~((0xFF : UInt64) <<< 32)) ||| passed.toUInt64 <<< 32

/-- What decides: the first word and number of the proposal, the stored readings, and the rule of the realm. -/
structure Sealed where
  first  : UInt64
  number : UInt64
  state  : PercGov.M64
  rule   : PercGov.Rule64

accounts Finalize := proposal, decision, realm

open Finalize in
/-- Op 5. Data: `[5]`. Nobody has to sign. -/
@[inline] def finalizeHandler (_now : UInt64) : Handler 2 (Fin count) 1 Sealed PercGov.M64 where
  targets := DslBranch.vec2 proposal decision
  specs := [
    (proposal, { writable := true, owner := .program, minSize := Proposal.size, exactSize := some Proposal.size
                 tag := some (Proposal.magicOff, PROP_MAGIC), errTag := PErr.badMagic }),
    (decision, { writable := true, owner := .program, minSize := Decision.size, exactSize := some Decision.size
                 tag := some (Decision.magicOff, DECISION_MAGIC), errTag := PErr.badMagic }),
    (realm, { owner := .program, minSize := Realm.size, exactSize := some Realm.size
              tag := some (Realm.magicOff, REALM_MAGIC), errTag := PErr.badMagic })]
  distinct := [(proposal, decision)]
  errAlias := PErr.aliased
  read := do
    Query.check (← Query.same (.field proposal Proposal.realmOff) (.account realm)) PErr.realmMismatch
    Query.check (← Query.same (.field decision Decision.proposalOff) (.account proposal)) PErr.wrongDecision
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
        marginBps := ← Query.word realm Realm.marginBpsOff
        minSlots := ← Query.word realm Realm.minSlotsOff
        step := ← Query.word realm Realm.stepOff } }
  compute := fun v slot => do
    Scalar.require (v.state.endSlot <= slot) PErr.tooEarly
    return v.state.decided v.rule
  fields := fun i v _ out => DslBranch.vec2
    (Writes.put Proposal.magicOff (withPassed v.first out.passed) Writes.nil)
    (Writes.put Decision.seenOff out.seen <|
      Writes.put Decision.slotsOff out.slots <|
      Writes.put Decision.passLastOff out.passLast <|
      Writes.put Decision.passAccOff out.passAcc <|
      Writes.put Decision.failLastOff out.failLast <|
      Writes.put Decision.failAccOff out.failAcc Writes.nil) i
  event := fun v _ out => ⟨5, v.number, out.passed.toUInt64, out.passAcc, out.failAcc⟩

end PercChain
