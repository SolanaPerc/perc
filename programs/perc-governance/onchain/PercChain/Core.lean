import LeanSVM.Verify.TypedStruct
import LeanSVM.Verify.TypedMath
import PercChain.PercolatorReader
import PercGov.ConditionalMachine

/-!
# The handlers of the program that reads real Lean Percolator markets

These are the handlers of `PercChain.Core.dispatch` (`CoreProgram.lean`) that the older program does not have. They
are written directly against the accounts, like the programs of percolator-lean, not in the declared handler form.
So they have NO promises (`WhoCan`, `Effect`) and NO proofs about what they do to accounts. What is proved is the
arithmetic they call: `PercGov.M64.observe`, `PercGov.Mark64.admits`, `PercGov.mark64`, `splitFits`, `mergeHas`,
`moveHas`, `outcome64`, `payout64` (`PercGov/Machine.lean`, `ConnectedMachine.lean`, `ConditionalMachine.lean`).

Where a side's price comes from. Each pair keeps one mark per side. Only a fill on that side moves it: a transfer of
that side's claims between two accounts, both signing, with the price they name; it counts from `minSize` on and
moves the mark by one `step` at most. Nothing in this program checks the named price against anything, and nothing
is charged for a fill. A reading (op 4) takes a side's price from that side's Lean Percolator market account, and
only when that account's mark is the pair's own mark for that side. The market account's mark alone is whatever its
price key posted; it is counted only as far as it agrees with the fills.

The vault is lamports of the pair account. Money in is sent to the pair account by a System transfer in the same
transaction, then op 8 credits what the account holds above what it has counted.
-/
set_option autoImplicit false

namespace PercChain

namespace PErr
  def notOwner     : UInt64 := 810
  def insufficient : UInt64 := 811
  def notDecided   : UInt64 := 812
  def wrongPair    : UInt64 := 813
  def markRefused  : UInt64 := 814
  def markMismatch : UInt64 := 815
  def nothingIn    : UInt64 := 816
  def badVeto      : UInt64 := 817
end PErr

namespace Core

open LeanSVM
open LeanSVM.Input
open LeanSVM.Verify

/-- A record of this program: not a second mention of an earlier account, owned by the program, of the exact size,
with its magic. -/
def checkRec (acc : AccountView) (progId : Ptr) (size : UInt64) (magic : UInt32) : SolanaM Unit := do
  AccountView.requireNonDup acc PErr.aliased
  SolanaM.require (← pubkeyEq (AccountView.ownerPtr acc) progId) Err.illegalOwner
  SolanaM.require ((← AccountView.dataLen acc) == size) Err.invalidAccountData
  SolanaM.require ((← loadU32 (AccountView.dataPtr acc) 0) == magic) PErr.badMagic

/-- An unused account of this program that signs. -/
def checkFresh (acc : AccountView) (progId : Ptr) (size : UInt64) : SolanaM Unit := do
  AccountView.requireNonDup acc PErr.aliased
  SolanaM.require (← AccountView.isWritable acc) Err.invalidAccountData
  SolanaM.require (← AccountView.isSigner acc) Err.missingRequiredSignature
  SolanaM.require (← pubkeyEq (AccountView.ownerPtr acc) progId) Err.illegalOwner
  SolanaM.require ((← AccountView.dataLen acc) == size) Err.invalidAccountData
  SolanaM.require ((← loadU32 (AccountView.dataPtr acc) 0) == 0) Err.accountAlreadyInitialized

/-- A market account of the Lean Percolator program `core`: owned by it, 464 bytes, first word "MKTP". -/
def checkMarket (m : AccountView) (core : Ptr) : SolanaM Unit := do
  AccountView.requireNonDup m PErr.aliased
  SolanaM.require (← pubkeyEq (AccountView.ownerPtr m) core) PErr.wrongMarket
  SolanaM.require ((← AccountView.dataLen m) == PercolatorMarket.size) PErr.wrongMarket
  SolanaM.require ((← loadU32 (AccountView.dataPtr m) 0) == CORE_MARKET_MAGIC) PErr.wrongMarket

/-- Somebody who signs, as a whole account entry. -/
def checkSigner (acc : AccountView) : SolanaM Unit := do
  AccountView.requireNonDup acc PErr.aliased
  SolanaM.require (← AccountView.isSigner acc) Err.missingRequiredSignature

/-- Op 3. Open a proposal and its pair. Accounts: `realm` (writable), `proposal`, `decision`, `pair` (three unused
accounts of this program that sign), `passMarket`, `failMarket` (two different market accounts of the realm's market
program, on one exchange, with one price key).
Data: `[3, actionKind, targetKind, newValue : u64, targetKey : 32, receiptProgram : 32, price : u64, minSize : u64,
maxAge : u64]`. `actionKind` 3 is a veto, and then `targetKey` is the proposal it is against. Both readings and both
marks start at `price`. -/
def handlePropose (input : Ptr) : SolanaM Unit := do
  let (n, realm, ix, progId) ← parseIxOnly input
  SolanaM.require (n >= 6 && ix.len >= 99) Err.invalidInstructionData
  let prop ← AccountView.nextCursor realm
  let dec ← AccountView.nextCursor prop
  let pair ← AccountView.nextCursor dec
  let passM ← AccountView.nextCursor pair
  let failM ← AccountView.nextCursor passM
  checkRec realm progId Realm.size REALM_MAGIC
  SolanaM.require (← AccountView.isWritable realm) Err.invalidAccountData
  checkFresh prop progId Proposal.size
  checkFresh dec progId Decision.size
  checkFresh pair progId Pair.size
  let rData := AccountView.dataPtr realm
  let pData := AccountView.dataPtr prop
  let dData := AccountView.dataPtr dec
  let qData := AccountView.dataPtr pair
  let pm := AccountView.dataPtr passM
  let fm := AccountView.dataPtr failM
  checkMarket passM (rData + Realm.marketProgramOff)
  checkMarket failM (rData + Realm.marketProgramOff)
  SolanaM.require (← pubkeyEq (pm + PercolatorMarket.dexOff) (fm + PercolatorMarket.dexOff)) PErr.wrongMarket
  SolanaM.require (← pubkeyEq (pm + PercolatorMarket.oracleAuthOff) (fm + PercolatorMarket.oracleAuthOff))
    PErr.wrongMarket
  let kind ← loadU8 ix.ptr 1
  let targetKind ← loadU8 ix.ptr 2
  let newValue ← loadU64 ix.ptr 3
  let price ← loadU64 ix.ptr 75
  let minSize ← loadU64 ix.ptr 83
  let maxAge ← loadU64 ix.ptr 91
  SolanaM.require (kind <= 3) PErr.badParams
  SolanaM.require (price > 0 && price <= PercGov.CAP64 && minSize > 0) PErr.badParams
  let margin ← Realm.get_marginBps rData
  let step ← Realm.get_step rData
  let period ← Realm.get_periodSlots rData
  let number ← Realm.get_nextProposalId rData
  SolanaM.require (margin <= 10000 && step <= PercGov.CAP64 && period <= PercGov.CAP64) PErr.badRule
  let base ← AccountView.lamports pair
  let now ← getClockSlot
  let votingEnd ← checkedAdd64 now period
  let nextNumber ← checkedAdd64 number 1
  Realm.set_nextProposalId rData nextNumber
  storeU64 pData 0 PROP_MAGIC.toUInt64
  Proposal.set_actionKind pData kind
  Proposal.set_targetKind pData targetKind
  Proposal.copy_realm pData (AccountView.keyPtr realm)
  Proposal.set_proposalId pData number
  Proposal.copy_targetKey pData (ix.ptr + 11)
  Proposal.copy_receiptProgram pData (ix.ptr + 43)
  Proposal.set_newValue pData newValue
  Proposal.set_votingEndSlot pData votingEnd
  Proposal.set_snapshotSupply pData 0
  Proposal.set_yesVotes pData 0
  storeU64 dData 0 DECISION_MAGIC.toUInt64
  Decision.copy_proposal dData (AccountView.keyPtr prop)
  Decision.set_seen dData now
  Decision.set_slots dData 0
  Decision.set_passLast dData price
  Decision.set_passAcc dData 0
  Decision.set_failLast dData price
  Decision.set_failAcc dData 0
  Decision.copy_passMarket dData (AccountView.keyPtr passM)
  Decision.copy_failMarket dData (AccountView.keyPtr failM)
  storeU64 qData 0 PAIR_MAGIC.toUInt64
  Pair.copy_proposal qData (AccountView.keyPtr prop)
  Pair.copy_coreProgram qData (rData + Realm.marketProgramOff)
  Pair.copy_dex qData (pm + PercolatorMarket.dexOff)
  Pair.copy_priceKey qData (pm + PercolatorMarket.oracleAuthOff)
  Pair.copy_passMarket qData (AccountView.keyPtr passM)
  Pair.copy_failMarket qData (AccountView.keyPtr failM)
  Pair.set_maxAge qData maxAge
  Pair.set_vault qData 0
  Pair.set_passMark qData price
  Pair.set_failMark qData price
  Pair.set_minSize qData minSize
  Pair.set_base qData base
  Pair.set_step qData step

/-- Op 4. Read the two markets of an open proposal. Accounts: `proposal`, `decision` (writable), `realm`, `pair`,
`passMarket`, `failMarket`. Data: `[4]`. Nobody has to sign.

Each market must be the account the pair names, of the pair's program, on its exchange, with its price key, and its
words must be admitted by `PercGov.Mark64.admits` (active, a mark above 0 and at most 2^24, set not after now, not
older than the market's own limit and the pair's). And its mark must be the pair's own mark for that side. Then the
handler computes `PercGov.M64.observe` with the two marks. -/
def handleObserve (input : Ptr) : SolanaM Unit := do
  let (n, prop, _, progId) ← parseIxOnly input
  SolanaM.require (n >= 6) Err.notEnoughAccountKeys
  let dec ← AccountView.nextCursor prop
  let realm ← AccountView.nextCursor dec
  let pair ← AccountView.nextCursor realm
  let passM ← AccountView.nextCursor pair
  let failM ← AccountView.nextCursor passM
  checkRec prop progId Proposal.size PROP_MAGIC
  checkRec dec progId Decision.size DECISION_MAGIC
  checkRec realm progId Realm.size REALM_MAGIC
  checkRec pair progId Pair.size PAIR_MAGIC
  SolanaM.require (← AccountView.isWritable dec) Err.invalidAccountData
  let pData := AccountView.dataPtr prop
  let dData := AccountView.dataPtr dec
  let rData := AccountView.dataPtr realm
  let qData := AccountView.dataPtr pair
  let pm := AccountView.dataPtr passM
  let fm := AccountView.dataPtr failM
  Proposal.require_realm pData (AccountView.keyPtr realm) PErr.realmMismatch
  Decision.require_proposal dData (AccountView.keyPtr prop) PErr.wrongDecision
  Pair.require_proposal qData (AccountView.keyPtr prop) PErr.wrongPair
  SolanaM.require ((← Proposal.get_passed pData) == 0) PErr.notOpen
  Pair.require_passMarket qData (AccountView.keyPtr passM) PErr.wrongMarket
  Pair.require_failMarket qData (AccountView.keyPtr failM) PErr.wrongMarket
  checkMarket passM (qData + Pair.coreProgramOff)
  checkMarket failM (qData + Pair.coreProgramOff)
  SolanaM.require (← pubkeyEq (pm + PercolatorMarket.dexOff) (qData + Pair.dexOff)) PErr.wrongMarket
  SolanaM.require (← pubkeyEq (fm + PercolatorMarket.dexOff) (qData + Pair.dexOff)) PErr.wrongMarket
  SolanaM.require (← pubkeyEq (pm + PercolatorMarket.oracleAuthOff) (qData + Pair.priceKeyOff)) PErr.wrongMarket
  SolanaM.require (← pubkeyEq (fm + PercolatorMarket.oracleAuthOff) (qData + Pair.priceKeyOff)) PErr.wrongMarket
  let maxAge ← Pair.get_maxAge qData
  let passMark ← Pair.get_passMark qData
  let failMark ← Pair.get_failMark qData
  let pass : PercGov.Mark64 := {
    magic := ← PercolatorMarket.get_magic pm
    status := ← PercolatorMarket.get_status pm
    mark := ← PercolatorMarket.get_markPrice pm
    slot := ← PercolatorMarket.get_lastOracleSlot pm
    maxStaleness := ← PercolatorMarket.get_maxStaleness pm }
  let fail : PercGov.Mark64 := {
    magic := ← PercolatorMarket.get_magic fm
    status := ← PercolatorMarket.get_status fm
    mark := ← PercolatorMarket.get_markPrice fm
    slot := ← PercolatorMarket.get_lastOracleSlot fm
    maxStaleness := ← PercolatorMarket.get_maxStaleness fm }
  let m : PercGov.M64 := {
    passed := 0
    endSlot := ← Proposal.get_votingEndSlot pData
    seen := ← Decision.get_seen dData
    slots := ← Decision.get_slots dData
    passLast := ← Decision.get_passLast dData
    passAcc := ← Decision.get_passAcc dData
    failLast := ← Decision.get_failLast dData
    failAcc := ← Decision.get_failAcc dData }
  let rule : PercGov.Rule64 := {
    marginBps := ← Realm.get_marginBps rData
    minSlots := ← Realm.get_minSlots rData
    step := ← Realm.get_step rData }
  let now ← getClockSlot
  SolanaM.require (pass.admits maxAge now) PErr.markRefused
  SolanaM.require (fail.admits maxAge now) PErr.markRefused
  SolanaM.require (pass.mark == passMark && fail.mark == failMark) PErr.markMismatch
  let out := m.observe rule now pass.mark fail.mark
  Decision.set_seen dData out.seen
  Decision.set_slots dData out.slots
  Decision.set_passLast dData out.passLast
  Decision.set_passAcc dData out.passAcc
  Decision.set_failLast dData out.failLast
  Decision.set_failAcc dData out.failAcc

/-- Op 7. Open an account in a pair. Accounts: `position` (an unused account of this program that signs), `pair`,
`owner` (signs). Data: `[7]`. `Conditional.Step.join`. -/
def handleJoin (input : Ptr) : SolanaM Unit := do
  let (n, pos, _, progId) ← parseIxOnly input
  SolanaM.require (n >= 3) Err.notEnoughAccountKeys
  let pair ← AccountView.nextCursor pos
  let owner ← AccountView.nextCursor pair
  checkFresh pos progId Position.size
  checkRec pair progId Pair.size PAIR_MAGIC
  checkSigner owner
  let sData := AccountView.dataPtr pos
  SolanaM.require ((← Pair.get_outcome (AccountView.dataPtr pair)) == 0) PErr.notOpen
  storeU64 sData 0 POSITION_MAGIC.toUInt64
  Position.copy_pair sData (AccountView.keyPtr pair)
  Position.copy_owner sData (AccountView.keyPtr owner)
  Position.set_pass sData 0
  Position.set_fail sData 0

/-- The pair and one account of it whose owner signs. Returns `(pair, position, owner, ix)`. -/
@[inline] def ownPosition (input : Ptr) : SolanaM (AccountView × AccountView × AccountView × LeanSVM.ByteSlice) := do
  let (n, pair, ix, progId) ← parseIxOnly input
  SolanaM.require (n >= 3) Err.notEnoughAccountKeys
  let pos ← AccountView.nextCursor pair
  let owner ← AccountView.nextCursor pos
  checkRec pair progId Pair.size PAIR_MAGIC
  checkRec pos progId Position.size POSITION_MAGIC
  checkSigner owner
  SolanaM.require (← AccountView.isWritable pair) Err.invalidAccountData
  SolanaM.require (← AccountView.isWritable pos) Err.invalidAccountData
  Position.require_pair (AccountView.dataPtr pos) (AccountView.keyPtr pair) PErr.wrongPair
  Position.require_owner (AccountView.dataPtr pos) (AccountView.keyPtr owner) PErr.notOwner
  return (pair, pos, owner, ix)

/-- Op 8. Money in. Accounts: `pair` (writable), `position` (writable), `owner` (signs). Data: `[8]`. What the pair
account holds above its base and its counted vault is credited: that much on the pass side and on the fail side of
the position, and in the vault. `Conditional.Step.split`. -/
def handleSplit (input : Ptr) : SolanaM Unit := do
  let (pair, pos, _, _) ← ownPosition input
  let qData := AccountView.dataPtr pair
  let sData := AccountView.dataPtr pos
  SolanaM.require ((← Pair.get_outcome qData) == 0) PErr.notOpen
  let held ← AccountView.lamports pair
  let base ← Pair.get_base qData
  let vault ← Pair.get_vault qData
  let counted ← checkedAdd64 base vault
  SolanaM.require (held > counted) PErr.nothingIn
  let x := held - counted
  let pass ← Position.get_pass sData
  let fail ← Position.get_fail sData
  SolanaM.require (PercGov.splitFits vault pass fail x) Err.arithmeticOverflow
  Pair.set_vault qData (vault + x)
  Position.set_pass sData (pass + x)
  Position.set_fail sData (fail + x)

/-- Op 9. Money out while the proposal is open. Accounts: `pair` (writable), `position` (writable), `owner` (signs,
writable). Data: `[9, x : u64]`. `x` of each side is given back and `x` lamports go to the owner.
`Conditional.Step.merge`. -/
def handleMerge (input : Ptr) : SolanaM Unit := do
  let (pair, pos, owner, ix) ← ownPosition input
  SolanaM.require (ix.len >= 9) Err.invalidInstructionData
  SolanaM.require (← AccountView.isWritable owner) Err.invalidAccountData
  let qData := AccountView.dataPtr pair
  let sData := AccountView.dataPtr pos
  SolanaM.require ((← Pair.get_outcome qData) == 0) PErr.notOpen
  let x ← loadU64 ix.ptr 1
  let vault ← Pair.get_vault qData
  let pass ← Position.get_pass sData
  let fail ← Position.get_fail sData
  SolanaM.require (PercGov.mergeHas vault pass fail x) PErr.insufficient
  let held ← AccountView.lamports pair
  let ownerHeld ← AccountView.lamports owner
  let left ← checkedSub64 held x PErr.insufficient
  let got ← checkedAdd64 ownerHeld x
  Pair.set_vault qData (vault - x)
  Position.set_pass sData (pass - x)
  Position.set_fail sData (fail - x)
  AccountView.setLamports pair left
  AccountView.setLamports owner got

/-- Op 10. A fill on one side. Accounts: `pair` (writable), `payer` position (writable), `receiver` position
(writable), the payer's owner (signs), the receiver's owner (signs). Data: `[10, side, amount : u64, price : u64]`,
`side` 1 for pass and 2 for fail. `amount` of that side's claims goes from the payer to the receiver
(`Conditional.Step.move`), and that side's mark follows the price by one step at most if the amount is at least
`minSize` (`PercGov.mark64`). The price is what the two say; this program checks only that it is at most 2^24. -/
def handleTrade (input : Ptr) : SolanaM Unit := do
  let (n, pair, ix, progId) ← parseIxOnly input
  SolanaM.require (n >= 5 && ix.len >= 18) Err.invalidInstructionData
  let payer ← AccountView.nextCursor pair
  let receiver ← AccountView.nextCursor payer
  let payerOwner ← AccountView.nextCursor receiver
  let receiverOwner ← AccountView.nextCursor payerOwner
  checkRec pair progId Pair.size PAIR_MAGIC
  checkRec payer progId Position.size POSITION_MAGIC
  checkRec receiver progId Position.size POSITION_MAGIC
  checkSigner payerOwner
  checkSigner receiverOwner
  SolanaM.require (← AccountView.isWritable pair) Err.invalidAccountData
  SolanaM.require (← AccountView.isWritable payer) Err.invalidAccountData
  SolanaM.require (← AccountView.isWritable receiver) Err.invalidAccountData
  let qData := AccountView.dataPtr pair
  let aData := AccountView.dataPtr payer
  let bData := AccountView.dataPtr receiver
  Position.require_pair aData (AccountView.keyPtr pair) PErr.wrongPair
  Position.require_pair bData (AccountView.keyPtr pair) PErr.wrongPair
  Position.require_owner aData (AccountView.keyPtr payerOwner) PErr.notOwner
  Position.require_owner bData (AccountView.keyPtr receiverOwner) PErr.notOwner
  SolanaM.require ((← Pair.get_outcome qData) == 0) PErr.notOpen
  let side ← loadU8 ix.ptr 1
  let amount ← loadU64 ix.ptr 2
  let price ← loadU64 ix.ptr 10
  SolanaM.require (side == PASS_SIDE || side == FAIL_SIDE) PErr.badParams
  SolanaM.require (price <= PercGov.CAP64) PErr.badParams
  let step ← Pair.get_step qData
  let minSize ← Pair.get_minSize qData
  if side == PASS_SIDE then
    let a ← Position.get_pass aData
    let b ← Position.get_pass bData
    let mark ← Pair.get_passMark qData
    SolanaM.require (PercGov.moveHas a b amount) PErr.insufficient
    Position.set_pass aData (a - amount)
    Position.set_pass bData (b + amount)
    Pair.set_passMark qData (PercGov.mark64 mark price amount step minSize)
  else
    let a ← Position.get_fail aData
    let b ← Position.get_fail bData
    let mark ← Pair.get_failMark qData
    SolanaM.require (PercGov.moveHas a b amount) PErr.insufficient
    Position.set_fail aData (a - amount)
    Position.set_fail bData (b + amount)
    Pair.set_failMark qData (PercGov.mark64 mark price amount step minSize)

/-- Op 11. The pair takes its outcome from its decided proposal, once. Accounts: `pair` (writable), `proposal`.
Data: `[11]`. Nobody has to sign. `Conditional.Pair.settle` with `PercGov.outcome64`. -/
def handleSettle (input : Ptr) : SolanaM Unit := do
  let (n, pair, _, progId) ← parseIxOnly input
  SolanaM.require (n >= 2) Err.notEnoughAccountKeys
  let prop ← AccountView.nextCursor pair
  checkRec pair progId Pair.size PAIR_MAGIC
  checkRec prop progId Proposal.size PROP_MAGIC
  SolanaM.require (← AccountView.isWritable pair) Err.invalidAccountData
  let qData := AccountView.dataPtr pair
  Pair.require_proposal qData (AccountView.keyPtr prop) PErr.wrongPair
  SolanaM.require ((← Pair.get_outcome qData) == 0) PErr.notOpen
  let outcome := PercGov.outcome64 (← Proposal.get_passed (AccountView.dataPtr prop))
  SolanaM.require (outcome != 0) PErr.notDecided
  Pair.set_outcome qData outcome

/-- Op 12. After the decision an account is paid its claim on the side that happened, and both its claims are
gone. Accounts: `pair` (writable), `position` (writable), `owner` (signs, writable). Data: `[12]`.
`Conditional.Step.redeem` with `PercGov.payout64`. -/
def handleRedeem (input : Ptr) : SolanaM Unit := do
  let (pair, pos, owner, _) ← ownPosition input
  SolanaM.require (← AccountView.isWritable owner) Err.invalidAccountData
  let qData := AccountView.dataPtr pair
  let sData := AccountView.dataPtr pos
  let outcome ← Pair.get_outcome qData
  SolanaM.require (outcome != 0) PErr.notDecided
  let vault ← Pair.get_vault qData
  let pay := PercGov.payout64 outcome (← Position.get_pass sData) (← Position.get_fail sData)
  let rest ← checkedSub64 vault pay PErr.insufficient
  let held ← AccountView.lamports pair
  let ownerHeld ← AccountView.lamports owner
  let left ← checkedSub64 held pay PErr.insufficient
  let got ← checkedAdd64 ownerHeld pay
  Pair.set_vault qData rest
  Position.set_pass sData 0
  Position.set_fail sData 0
  AccountView.setLamports pair left
  AccountView.setLamports owner got

/-- Op 13. A veto that passed takes a passed proposal back. Accounts: `veto` (a proposal of kind 3 that passed and
whose `targetKey` is `original`), `original` (writable, passed, not itself a veto), `realm` (of both). Data: `[13]`.
Nobody has to sign. Writes `passed = 2` into `original`, the value the test governance module of percolator-lean
writes for "vetoed" and the one its Incentives program asks for before it cancels a pending change. -/
def handleVeto (input : Ptr) : SolanaM Unit := do
  let (n, veto, _, progId) ← parseIxOnly input
  SolanaM.require (n >= 3) Err.notEnoughAccountKeys
  let orig ← AccountView.nextCursor veto
  let realm ← AccountView.nextCursor orig
  checkRec veto progId Proposal.size PROP_MAGIC
  checkRec orig progId Proposal.size PROP_MAGIC
  checkRec realm progId Realm.size REALM_MAGIC
  SolanaM.require (← AccountView.isWritable orig) Err.invalidAccountData
  let vData := AccountView.dataPtr veto
  let oData := AccountView.dataPtr orig
  Proposal.require_realm vData (AccountView.keyPtr realm) PErr.realmMismatch
  Proposal.require_realm oData (AccountView.keyPtr realm) PErr.realmMismatch
  Proposal.require_targetKey vData (AccountView.keyPtr orig) PErr.badVeto
  SolanaM.require ((← Proposal.get_actionKind vData) == 3) PErr.badVeto
  SolanaM.require ((← Proposal.get_actionKind oData) != 3) PErr.badVeto
  SolanaM.require ((← Proposal.get_passed vData) == 1) PErr.badVeto
  SolanaM.require ((← Proposal.get_passed oData) == 1) PErr.notOpen
  Proposal.set_passed oData 2

end Core
end PercChain
