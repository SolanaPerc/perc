import LeanSVM.Svm.AccountsMacro
import LeanSVM.Verify.DslBranch
import LeanSVM.Verify.DslPubkeyQuery
import LeanSVM.Verify.HandlerForm
import PercChain.Layout
import PercGov.Machine

/-!
# Read the two markets (Op 4)

Anyone can ask the program to read the prices of the two markets of an open proposal. The markets are the two accounts that the
decision record names since the proposal was opened; each must still be an account of the realm's market program
that names this proposal and its side. The handler computes `PercGov.M64.observe`, the 64-bit
form of the rules: time since the last reading is counted at the old readings, then each reading moves toward the new
price by one step at most. Prices over 2^24 count as 2^24, and time after the end of the period does not count.
-/
set_option autoImplicit false

namespace PercChain
open LeanSVM LeanSVM.Verify LeanSVM.Verify.Query LeanSVM.Verify.VerifiedHandler

/-- What a reading needs: the number of the proposal, the stored readings, the rule, and the two prices. -/
structure Reported where
  number : UInt64
  state  : PercGov.M64
  rule   : PercGov.Rule64
  pass   : UInt64
  fail   : UInt64

accounts Observe := proposal, decision, realm, passMarket, failMarket

open Observe in
/-- Op 4. Data: `[4]`. Nobody has to sign. -/
@[inline] def observeHandler (_now : UInt64) : Handler 1 (Fin count) 1 Reported PercGov.M64 where
  targets := fun _ => decision
  specs := [
    (proposal, { owner := .program, minSize := Proposal.size, exactSize := some Proposal.size
                 tag := some (Proposal.magicOff, PROP_MAGIC), errTag := PErr.badMagic }),
    (decision, { writable := true, owner := .program, minSize := Decision.size, exactSize := some Decision.size
                 tag := some (Decision.magicOff, DECISION_MAGIC), errTag := PErr.badMagic }),
    (realm, { owner := .program, minSize := Realm.size, exactSize := some Realm.size
              tag := some (Realm.magicOff, REALM_MAGIC), errTag := PErr.badMagic }),
    (passMarket, { minSize := 48 }),
    (failMarket, { minSize := 48 })]
  errAlias := PErr.aliased
  read := do
    Query.check (← Query.same (.field proposal Proposal.realmOff) (.account realm)) PErr.realmMismatch
    Query.check (← Query.same (.field decision Decision.proposalOff) (.account proposal)) PErr.wrongDecision
    Query.check ((← Query.byte proposal Proposal.passedOff) == 0) PErr.notOpen
    Query.check (← Query.same (.field decision Decision.passMarketOff) (.account passMarket)) PErr.wrongMarket
    Query.check (← Query.same (.field decision Decision.failMarketOff) (.account failMarket)) PErr.wrongMarket
    Query.check (← Query.same (.owner passMarket) (.field realm Realm.marketProgramOff)) PErr.wrongMarket
    Query.check ((← Query.tag passMarket Market.magicOff) == MARKET_MAGIC) PErr.wrongMarket
    Query.check ((← Query.byte passMarket Market.sideOff) == PASS_SIDE) PErr.wrongMarket
    Query.check (← Query.same (.field passMarket Market.proposalOff) (.account proposal)) PErr.wrongMarket
    Query.check (← Query.same (.owner failMarket) (.field realm Realm.marketProgramOff)) PErr.wrongMarket
    Query.check ((← Query.tag failMarket Market.magicOff) == MARKET_MAGIC) PErr.wrongMarket
    Query.check ((← Query.byte failMarket Market.sideOff) == FAIL_SIDE) PErr.wrongMarket
    Query.check (← Query.same (.field failMarket Market.proposalOff) (.account proposal)) PErr.wrongMarket
    return {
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
        step := ← Query.word realm Realm.stepOff }
      pass := ← Query.word passMarket Market.priceOff
      fail := ← Query.word failMarket Market.priceOff }
  compute := fun v slot => Pure.pure (v.state.observe v.rule slot v.pass v.fail)
  fields := fun _ _ _ out =>
    Writes.put Decision.seenOff out.seen <|
    Writes.put Decision.slotsOff out.slots <|
    Writes.put Decision.passLastOff out.passLast <|
    Writes.put Decision.passAccOff out.passAcc <|
    Writes.put Decision.failLastOff out.failLast <|
    Writes.put Decision.failAccOff out.failAcc Writes.nil
  event := fun v _ out => ⟨4, v.number, out.seen, out.passLast, out.failLast⟩

end PercChain
