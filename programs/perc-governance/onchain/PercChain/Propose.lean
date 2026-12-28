import LeanSVM.Svm.AccountsMacro
import LeanSVM.Verify.DslBranch
import LeanSVM.Verify.DslMultiWrite
import LeanSVM.Verify.DslPubkeyQuery
import LeanSVM.Verify.HandlerForm
import PercChain.Layout
import PercGov.Machine

/-!
# Open a proposal (Op 3)

Anyone can open one, in two unused accounts of this program that sign: the proposal and the record of its two
markets. The call names the two markets, and they are written into that record for good. Both markets start at the same price, which the caller names, so a new proposal is a tie, and a tie fails.
Nothing in the realm changes except the number that the next proposal gets.

The handler refuses a realm whose rule is outside the range of `PercGov/Machine.lean` (margin over 100%, step or
period over 2^24), and a starting price over 2^24. So what it writes stands for `PercGov.Proposal.open`.
-/
set_option autoImplicit false

namespace PercChain
open LeanSVM LeanSVM.Verify LeanSVM.Verify.Query LeanSVM.Verify.VerifiedHandler
open LeanSVM.Verify.DslPubkeyQuery

/-- The kinds of action that the other programs read: 0 add a target, 1 set a weight, 2 set a rate. -/
def MAX_KIND : UInt8 := 2

accounts Propose := realm, proposal, decision, passMarket, failMarket

structure Proposed where
  actionKind     : UInt8
  targetKind     : UInt8
  newValue       : UInt64
  targetKey      : Pubkey
  receiptProgram : Pubkey
  realm          : Pubkey
  proposal       : Pubkey
  passMarket     : Pubkey
  failMarket     : Pubkey
  number         : UInt64
  period         : UInt64
  price          : UInt64

structure Opened where
  votingEnd  : UInt64
  nextNumber : UInt64

/-- The first eight bytes of a proposal that is open: the magic number, `passed = 0`, and the two kinds. -/
@[inline] def openWord (actionKind targetKind : UInt8) : UInt64 :=
  PROP_MAGIC.toUInt64 ||| actionKind.toUInt64 <<< 40 ||| targetKind.toUInt64 <<< 48

/-- An unused account of this program that signs. -/
@[inline] def unusedSpec {ι : Type} (size : UInt64) : AccountSpec ι :=
  { writable := true
    signer := true
    owner := .program
    minSize := size
    exactSize := some size
    tag := some (0, 0)
    errTag := Err.accountAlreadyInitialized }

open Propose in
/-- Op 3. Data: `[3, actionKind, targetKind, newValue : u64, targetKey : 32, receiptProgram : 32, price : u64]`. -/
@[inline] def proposeHandler (_now : UInt64) : Handler 3 (Fin count) 83 Proposed Opened where
  targets := DslMultiWrite.vec3 realm proposal decision
  specs := [
    (realm, { writable := true, owner := .program, minSize := Realm.size, exactSize := some Realm.size
              tag := some (Realm.magicOff, REALM_MAGIC), errTag := PErr.badMagic }),
    (proposal, unusedSpec Proposal.size),
    (decision, unusedSpec Decision.size),
    (passMarket, { minSize := 48 }),
    (failMarket, { minSize := 48 })]
  distinct := [(realm, proposal), (realm, decision), (proposal, decision)]
  errAlias := PErr.aliased
  read := do
    let kind ← Query.argByteAt 1
    Query.check (kind <= MAX_KIND) PErr.badParams
    let price ← Query.arg 75
    Query.check (price <= PercGov.CAP64) PErr.badParams
    let margin ← Query.word realm Realm.marginBpsOff
    Query.check (margin <= 10000) PErr.badRule
    let step ← Query.word realm Realm.stepOff
    Query.check (step <= PercGov.CAP64) PErr.badRule
    let period ← Query.word realm Realm.periodSlotsOff
    Query.check (period <= PercGov.CAP64) PErr.badRule
    Query.check (← Query.same (.owner passMarket) (.field realm Realm.marketProgramOff)) PErr.wrongMarket
    Query.check ((← Query.tag passMarket Market.magicOff) == MARKET_MAGIC) PErr.wrongMarket
    Query.check ((← Query.byte passMarket Market.sideOff) == PASS_SIDE) PErr.wrongMarket
    Query.check (← Query.same (.field passMarket Market.proposalOff) (.account proposal)) PErr.wrongMarket
    Query.check (← Query.same (.owner failMarket) (.field realm Realm.marketProgramOff)) PErr.wrongMarket
    Query.check ((← Query.tag failMarket Market.magicOff) == MARKET_MAGIC) PErr.wrongMarket
    Query.check ((← Query.byte failMarket Market.sideOff) == FAIL_SIDE) PErr.wrongMarket
    Query.check (← Query.same (.field failMarket Market.proposalOff) (.account proposal)) PErr.wrongMarket
    return ⟨kind, ← Query.argByteAt 2, ← Query.arg 3, ← argPubkey 11, ← argPubkey 43, ← readKey realm,
      ← readKey proposal, ← readKey passMarket, ← readKey failMarket, ← Query.word realm Realm.nextProposalIdOff, period, price⟩
  compute := fun v slot => do
    let votingEnd ← Scalar.add slot v.period
    let nextNumber ← Scalar.add v.number 1
    return ⟨votingEnd, nextNumber⟩
  fields := fun i v slot new => DslMultiWrite.vec3
    (Writes.put Realm.nextProposalIdOff new.nextNumber Writes.nil)
    (Writes.put Proposal.magicOff (openWord v.actionKind v.targetKind) <|
      putPubkey Proposal.realmOff v.realm <|
      Writes.put Proposal.proposalIdOff v.number <|
      putPubkey Proposal.targetKeyOff v.targetKey <|
      putPubkey Proposal.receiptProgramOff v.receiptProgram <|
      Writes.put Proposal.newValueOff v.newValue <|
      Writes.put Proposal.votingEndSlotOff new.votingEnd <|
      Writes.put Proposal.snapshotSupplyOff 0 <|
      Writes.put Proposal.yesVotesOff 0 Writes.nil)
    (Writes.put Decision.magicOff DECISION_MAGIC.toUInt64 <|
      putPubkey Decision.proposalOff v.proposal <|
      Writes.put Decision.seenOff slot <|
      Writes.put Decision.slotsOff 0 <|
      Writes.put Decision.passLastOff v.price <|
      Writes.put Decision.passAccOff 0 <|
      Writes.put Decision.failLastOff v.price <|
      Writes.put Decision.failAccOff 0 <|
      putPubkey Decision.passMarketOff v.passMarket <|
      putPubkey Decision.failMarketOff v.failMarket Writes.nil) i
  event := fun v _ new => ⟨3, v.number, new.votingEnd, v.price, 0⟩

end PercChain
