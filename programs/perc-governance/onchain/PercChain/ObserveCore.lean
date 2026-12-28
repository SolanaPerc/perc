import LeanSVM.Svm.AccountsMacro
import LeanSVM.Verify.DslBranch
import LeanSVM.Verify.DslPubkeyQuery
import LeanSVM.Verify.HandlerForm
import PercChain.Observe
import PercChain.PercolatorReader

/-!
# Read the two Lean Percolator markets of a proposal (candidate for Op 4)

NOT in the table of handlers, and not in the compiled program. It replaces `Observe.lean` once the pair program
exists and the promises of this handler are proved as those of Op 4 are.

The pair record of the realm's pair program names the proposal, its two markets, their program, their exchange, their
price key and the age limit. Each market must be that account, owned by that program, 456 bytes, with that exchange
and that price key, and its words must be admitted by `PercGov.Mark64.admits`. Then the handler computes
`PercGov.M64.observe` with the two marks, which is `PercGov.M64.observeMarkets`.
-/
set_option autoImplicit false

namespace PercChain
open LeanSVM LeanSVM.Verify LeanSVM.Verify.Query LeanSVM.Verify.VerifiedHandler

accounts ObserveCore := proposal, decision, realm, pair, passMarket, failMarket

open ObserveCore in
/-- Candidate Op 4. Data: `[4]`. Nobody has to sign. -/
@[inline] def observeCoreHandler (now : UInt64) : Handler 1 (Fin count) 1 Reported PercGov.M64 where
  targets := fun _ => decision
  specs := [
    (proposal, { owner := .program, minSize := Proposal.size, exactSize := some Proposal.size
                 tag := some (Proposal.magicOff, PROP_MAGIC), errTag := PErr.badMagic }),
    (decision, { writable := true, owner := .program, minSize := Decision.size, exactSize := some Decision.size
                 tag := some (Decision.magicOff, DECISION_MAGIC), errTag := PErr.badMagic }),
    (realm, { owner := .program, minSize := Realm.size, exactSize := some Realm.size
              tag := some (Realm.magicOff, REALM_MAGIC), errTag := PErr.badMagic }),
    (pair, { minSize := Pair.size, exactSize := some Pair.size
             tag := some (Pair.magicOff, PAIR_MAGIC), errTag := PErr.wrongMarket }),
    (passMarket, { minSize := PercolatorMarket.size, exactSize := some PercolatorMarket.size }),
    (failMarket, { minSize := PercolatorMarket.size, exactSize := some PercolatorMarket.size })]
  errAlias := PErr.aliased
  read := do
    Query.check (← Query.same (.field proposal Proposal.realmOff) (.account realm)) PErr.realmMismatch
    Query.check (← Query.same (.field decision Decision.proposalOff) (.account proposal)) PErr.wrongDecision
    Query.check ((← Query.byte proposal Proposal.passedOff) == 0) PErr.notOpen
    -- the pair is a record of the realm's pair program, for this proposal, and names the two markets
    Query.check (← Query.same (.owner pair) (.field realm Realm.marketProgramOff)) PErr.wrongMarket
    Query.check (← Query.same (.field pair Pair.proposalOff) (.account proposal)) PErr.wrongMarket
    Query.check (← Query.same (.field pair Pair.passMarketOff) (.account passMarket)) PErr.wrongMarket
    Query.check (← Query.same (.field pair Pair.failMarketOff) (.account failMarket)) PErr.wrongMarket
    Query.check (← Query.same (.field decision Decision.passMarketOff) (.account passMarket)) PErr.wrongMarket
    Query.check (← Query.same (.field decision Decision.failMarketOff) (.account failMarket)) PErr.wrongMarket
    -- each market is a market of the pair's program, on its exchange, with its price key
    Query.check (← Query.same (.owner passMarket) (.field pair Pair.coreProgramOff)) PErr.wrongMarket
    Query.check (← Query.same (.field passMarket PercolatorMarket.dexOff) (.field pair Pair.dexOff)) PErr.wrongMarket
    Query.check (← Query.same (.field passMarket PercolatorMarket.oracleAuthOff) (.field pair Pair.priceKeyOff)) PErr.wrongMarket
    Query.check (← Query.same (.owner failMarket) (.field pair Pair.coreProgramOff)) PErr.wrongMarket
    Query.check (← Query.same (.field failMarket PercolatorMarket.dexOff) (.field pair Pair.dexOff)) PErr.wrongMarket
    Query.check (← Query.same (.field failMarket PercolatorMarket.oracleAuthOff) (.field pair Pair.priceKeyOff)) PErr.wrongMarket
    let maxAge ← Query.word pair Pair.maxAgeOff
    let pass := ({
      magic := ← Query.tag passMarket PercolatorMarket.magicOff
      status := ← Query.byte passMarket PercolatorMarket.statusOff
      mark := ← Query.word passMarket PercolatorMarket.markPriceOff
      slot := ← Query.word passMarket PercolatorMarket.lastOracleSlotOff
      maxStaleness := ← Query.word passMarket PercolatorMarket.maxStalenessOff } : PercGov.Mark64)
    let fail := ({
      magic := ← Query.tag failMarket PercolatorMarket.magicOff
      status := ← Query.byte failMarket PercolatorMarket.statusOff
      mark := ← Query.word failMarket PercolatorMarket.markPriceOff
      slot := ← Query.word failMarket PercolatorMarket.lastOracleSlotOff
      maxStaleness := ← Query.word failMarket PercolatorMarket.maxStalenessOff } : PercGov.Mark64)
    Query.check (pass.admits maxAge now) PErr.wrongMarket
    Query.check (fail.admits maxAge now) PErr.wrongMarket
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
      pass := pass.mark
      fail := fail.mark }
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
