/-
  A candidate fix for the read-bounds refusals of `PercChain.Core`, tried in a copy. NOT the program:
  nothing imports this file and `onchain/` is unchanged, so the recorded bytes do not depend on it.

  What it changes in the copy (handlers `fix*`), each change keeping what the handler does:
    1. the account count is checked first, the accounts are stepped with an always-inline copy of
       `nextCursor`, and the walk to the instruction data starts after them (not `parseIxOnly`);
    2. each account-size check is repeated in the handler after the shared check that already made it.

  Verdicts at the pinned lean-svm commit, 28 Dec 2026 (about 13 minutes: `lake env lean <this file>`
  inside the built onchain package):
    PASS           fixJoin fixSplit fixMerge fixTrade fixSettle fixRedeem fixVeto, and `dispatch7`,
                   a dispatcher over those seven
    NOT CERTIFIED  fixObserve: only the clock read is refused (`ncObserve`, the same handler with the
                   clock read swapped for a header read, passes)
    NOT CERTIFIED  fixPropose: the clock read, and a 32-byte copy out of the instruction data through
                   the shared `pubkeyCopy`, which gets no instruction-length fact (`ncPropose` fails there)
    NOT CERTIFIED  dispatch11, all eleven ops: refused inside `handleOpenRealm`, the toolkit's own
                   declared-handler form, before any clock read
  So the whole program cannot be certified at this toolkit commit; seven of its handlers can.
  A PASS is the toolkit's IR-level statement with its own premises (`minSlots`), not an audit.
-/
import LeanSVM.Compiler.CertifyDriver
import LeanSVM.Compiler.DataLenBoundsCertify
import PercChain.CoreProgram
open Lean Elab Command
open LeanSVM.Compiler
open LeanSVM.Compiler.DataLenBounds

abbrev HC := List (String × FuncDataLenCert)

def baseOf : Stmt → Option VReg
  | .load _ _ b _ => some b | .store _ b _ _ => some b | .storeImm _ b _ _ => some b | _ => none

def syms (p : Program) : List String :=
  let fs := p.entry :: p.helpers.toList
  (fs.flatMap fun f => f.blocks.toList.flatMap fun b => b.stmts.toList.filterMap fun s =>
    match s with | .syscall _ sym _ => some sym | _ => none).eraseDups

mutual
partial def dStmts (ns rank : Nat) (helpers : List Func) (depth : Nat) (fname : String) (bid : BlockId) :
    Nat → List Stmt → DataLenEnv → HC → Except String (DataLenEnv × HC)
  | _, [], env, acc => .ok (env, acc)
  | i, s :: rest, env, acc => do
    let acc' ← dResolve ns helpers depth acc s env
    match checkAndStepStmt ns rank helpers acc' env s with
    | some env' => dStmts ns rank helpers depth fname bid (i+1) rest env' acc'
    | none =>
      let bk := match baseOf s with | some b => s!" baseKind={reprStr (env.getReg b)}" | none => ""
      let ak := match s with
        | .syscall _ _ args | .call _ _ args | .callTagWord _ _ _ args => s!" argKinds={reprStr (args.map env.getReg)}"
        | _ => ""
      .error s!"REJECT in {fname} block {bid} stmt #{i}: {reprStr s}{bk}{ak} minLen={reprStr env.minLen} numAccs={reprStr env.numAccs} preCpi={env.preCpi}"

partial def dResolve (ns : Nat) (helpers : List Func) (depth : Nat) (acc : HC) (s : Stmt) (env : DataLenEnv) :
    Except String HC :=
  match s with
  | .call _ lbl args | .callTagWord _ _ lbl args =>
    match helpers.find? (fun h => h.labelPrefix == lbl) with
    | none => .error s!"call to unknown helper {lbl}"
    | some hf =>
      if acc.any (fun p => p.1 == lbl && callAccepts depth env hf args p.2) then .ok acc
      else if depth == 0 then .error s!"call depth exhausted at {lbl}"
      else if !funcHasNoCpi hf then .error s!"helper {lbl} contains CPI"
      else do
        let c : FuncDataLenCert := { paramKinds := args.map env.getReg, paramMinLens := env.minLen,
                                     paramPreCpi := env.preCpi, rank := depth - 1, blocks := [] }
        match dFunc ns helpers (depth - 1) hf c acc with
        | .ok (hc, acc') => .ok (acc' ++ [(lbl, hc)])
        | .error e => .error s!"{e}\n   called from helper-call {lbl} with argKinds={reprStr (args.map env.getReg)}"
  | _ => .ok acc

partial def dWork (ns rank : Nat) (helpers : List Func) (depth : Nat) (f : Func) :
    Nat → List (BlockId × DataLenEnv) → List BlockId → HC → Except String (List (BlockId × DataLenEnv) × HC)
  | 0, _, _, _ => .error s!"fuel exhausted in {f.name}"
  | _+1, m, [], acc => .ok (m, acc)
  | fuel+1, m, bid :: rest, acc =>
    match findBlockById? f.blocks.toList bid, assocGet m bid with
    | some blk, some env0 => do
      let (env1, acc') ← dStmts ns rank helpers depth f.name bid 0 blk.stmts.toList env0 acc
      match propagateTerm f.blocks.toList blk env1 m rest with
      | none => .error s!"edge mismatch in {f.name} block {bid}"
      | some (m', wl') => dWork ns rank helpers depth f fuel m' wl' acc'
    | _, _ => .error s!"missing block {bid} in {f.name}"

partial def dFunc (ns : Nat) (helpers : List Func) (depth : Nat) (f : Func) (c : FuncDataLenCert) (acc : HC) :
    Except String (FuncDataLenCert × HC) := do
  let initEnv := DataLenEnv.ofParams f.params c.paramKinds c.paramMinLens c.paramPreCpi
  let (m, acc') ← dWork ns c.rank helpers depth f ((f.blocks.size + 1) * 32) [(0, initEnv)] [0] acc
  .ok ({ c with blocks := m }, acc')
end

def why (src : Name) : CommandElabM Unit := do
  match diagnoseStrict (← getEnv) src with
  | .error _ => logInfo m!"{src}: NOT COMPILABLE"
  | .ok r =>
    let p := r.optProg
    let mut out := s!"== {src}: entry params={p.entry.params.size} helpers={p.helpers.size} syscalls={syms p}\n"
    let mut seen : List String := []
    for i in [0:16] do
      let ns := i + 1
      let entry : FuncDataLenCert :=
        { paramKinds := if p.entry.params.size == 0 then #[] else #[.inputPtr] ++ Array.replicate (p.entry.params.size - 1) .unknown
          rank := maxInferDepth, blocks := [] }
      let msg := match dFunc ns p.helpers.toList maxInferDepth p.entry entry [] with
        | .ok _ => "inference OK (then final check decides)"
        | .error e => e
      if !seen.contains msg then
        seen := msg :: seen
        out := out ++ s!"-- maxSlots={ns}: {msg}\n"
    logInfo out


namespace LeanSVM.AccountView
open LeanSVM LeanSVM.Input
/-- `nextCursor`, word for word, under a name the compiler never turns into a shared subroutine. -/
@[inline] def stepIn (acc : AccountView) : SolanaM Ptr := do
  let dup ← rawLoadU8 acc
  if dup == ABI.nonDupMarker then
    let dlen ← rawLoadU64 (acc + ABI.accDataLenOffset)
    let stride := (dlen + ABI.accStrideRoundAdd) &&& ABI.align8Mask
    return acc + stride
  else
    return acc + 8
/-- `Input.skipAccounts`, word for word, on `stepIn`. -/
def skipIn (cursor : Ptr) (remaining : UInt64) : SolanaM Ptr := do
  if h : remaining = 0 then
    return cursor
  else
    let next ← stepIn cursor
    skipIn next (remaining - 1)
termination_by remaining.toNat
decreasing_by
  have h1 : (1 : UInt64).toNat = 1 := rfl
  have hpos : 0 < remaining.toNat := by
    have hne : remaining.toNat ≠ 0 := fun hz => h (UInt64.toNat_inj.mp (by rw [hz]; rfl))
    omega
  change (remaining - 1).toNat < remaining.toNat
  rw [UInt64.toNat_sub_of_le, h1]
  · omega
  · exact UInt64.le_iff_toNat_le.mpr (by rw [h1]; omega)
end LeanSVM.AccountView

namespace PercChain
namespace CoreFix
open LeanSVM LeanSVM.Input LeanSVM.Verify PercChain.Core

@[inline] def recOk (acc : AccountView) (progId : Ptr) (size : UInt64) (magic : UInt32) : SolanaM Unit := do
  checkRec acc progId size magic
  SolanaM.require ((← AccountView.dataLen acc) == size) Err.invalidAccountData
@[inline] def freshOk (acc : AccountView) (progId : Ptr) (size : UInt64) : SolanaM Unit := do
  checkFresh acc progId size
  SolanaM.require ((← AccountView.dataLen acc) == size) Err.invalidAccountData
@[inline] def marketOk (m : AccountView) (core : Ptr) : SolanaM Unit := do
  checkMarket m core
  SolanaM.require ((← AccountView.dataLen m) == PercolatorMarket.size) PErr.wrongMarket

/-- Op 3. Open a proposal and its pair. Accounts: `realm` (writable), `proposal`, `decision`, `pair` (three unused
accounts of this program that sign), `passMarket`, `failMarket` (two different market accounts of the realm's market
program, on one exchange, with one price key).
Data: `[3, actionKind, targetKind, newValue : u64, targetKey : 32, receiptProgram : 32, price : u64, minSize : u64,
maxAge : u64]`. `actionKind` 3 is a veto, and then `targetKey` is the proposal it is against. Both readings and both
marks start at `price`. -/
def fixPropose (input : Ptr) : SolanaM Unit := do
  let n ← numAccounts input
  SolanaM.require (n >= 6) Err.invalidInstructionData
  let realm := firstAccount input
  let prop ← AccountView.stepIn realm
  let dec ← AccountView.stepIn prop
  let pair ← AccountView.stepIn dec
  let passM ← AccountView.stepIn pair
  let failM ← AccountView.stepIn passM
  let afterK ← AccountView.stepIn failM
  let endp ← AccountView.skipIn afterK (n - 6)
  let ixLen ← rawLoadU64 endp
  let ixPtr := endp + 8
  let ix : LeanSVM.ByteSlice := { ptr := ixPtr, len := ixLen }
  let progId := ixPtr + ixLen
  SolanaM.require (ix.len >= 99) Err.invalidInstructionData
  recOk realm progId Realm.size REALM_MAGIC
  SolanaM.require (← AccountView.isWritable realm) Err.invalidAccountData
  freshOk prop progId Proposal.size
  freshOk dec progId Decision.size
  freshOk pair progId Pair.size
  let rData := AccountView.dataPtr realm
  let pData := AccountView.dataPtr prop
  let dData := AccountView.dataPtr dec
  let qData := AccountView.dataPtr pair
  let pm := AccountView.dataPtr passM
  let fm := AccountView.dataPtr failM
  marketOk passM (rData + Realm.marketProgramOff)
  marketOk failM (rData + Realm.marketProgramOff)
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
fixr computes `PercGov.M64.observe` with the two marks. -/
def fixObserve (input : Ptr) : SolanaM Unit := do
  let n ← numAccounts input
  SolanaM.require (n >= 6) Err.notEnoughAccountKeys
  let prop := firstAccount input
  let dec ← AccountView.stepIn prop
  let realm ← AccountView.stepIn dec
  let pair ← AccountView.stepIn realm
  let passM ← AccountView.stepIn pair
  let failM ← AccountView.stepIn passM
  let afterK ← AccountView.stepIn failM
  let endp ← AccountView.skipIn afterK (n - 6)
  let ixLen ← rawLoadU64 endp
  let ixPtr := endp + 8
  let _ix : LeanSVM.ByteSlice := { ptr := ixPtr, len := ixLen }
  let progId := ixPtr + ixLen
  recOk prop progId Proposal.size PROP_MAGIC
  recOk dec progId Decision.size DECISION_MAGIC
  recOk realm progId Realm.size REALM_MAGIC
  recOk pair progId Pair.size PAIR_MAGIC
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
  marketOk passM (qData + Pair.coreProgramOff)
  marketOk failM (qData + Pair.coreProgramOff)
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
def fixJoin (input : Ptr) : SolanaM Unit := do
  let n ← numAccounts input
  SolanaM.require (n >= 3) Err.notEnoughAccountKeys
  let pos := firstAccount input
  let pair ← AccountView.stepIn pos
  let owner ← AccountView.stepIn pair
  let afterK ← AccountView.stepIn owner
  let endp ← AccountView.skipIn afterK (n - 3)
  let ixLen ← rawLoadU64 endp
  let ixPtr := endp + 8
  let _ix : LeanSVM.ByteSlice := { ptr := ixPtr, len := ixLen }
  let progId := ixPtr + ixLen
  freshOk pos progId Position.size
  recOk pair progId Pair.size PAIR_MAGIC
  Core.checkSigner owner
  let sData := AccountView.dataPtr pos
  SolanaM.require ((← Pair.get_outcome (AccountView.dataPtr pair)) == 0) PErr.notOpen
  storeU64 sData 0 POSITION_MAGIC.toUInt64
  Position.copy_pair sData (AccountView.keyPtr pair)
  Position.copy_owner sData (AccountView.keyPtr owner)
  Position.set_pass sData 0
  Position.set_fail sData 0

/-- The pair and one account of it whose owner signs. Returns `(pair, position, owner, ix)`. -/
@[inline] def ownPositionFix (input : Ptr) : SolanaM (AccountView × AccountView × AccountView × LeanSVM.ByteSlice) := do
  let n ← numAccounts input
  SolanaM.require (n >= 3) Err.notEnoughAccountKeys
  let pair := firstAccount input
  let pos ← AccountView.stepIn pair
  let owner ← AccountView.stepIn pos
  let afterK ← AccountView.stepIn owner
  let endp ← AccountView.skipIn afterK (n - 3)
  let ixLen ← rawLoadU64 endp
  let ixPtr := endp + 8
  let ix : LeanSVM.ByteSlice := { ptr := ixPtr, len := ixLen }
  let progId := ixPtr + ixLen
  recOk pair progId Pair.size PAIR_MAGIC
  recOk pos progId Position.size POSITION_MAGIC
  Core.checkSigner owner
  SolanaM.require (← AccountView.isWritable pair) Err.invalidAccountData
  SolanaM.require (← AccountView.isWritable pos) Err.invalidAccountData
  Position.require_pair (AccountView.dataPtr pos) (AccountView.keyPtr pair) PErr.wrongPair
  Position.require_owner (AccountView.dataPtr pos) (AccountView.keyPtr owner) PErr.notOwner
  return (pair, pos, owner, ix)

/-- Op 8. Money in. Accounts: `pair` (writable), `position` (writable), `owner` (signs). Data: `[8]`. What the pair
account holds above its base and its counted vault is credited: that much on the pass side and on the fail side of
the position, and in the vault. `Conditional.Step.split`. -/
def fixSplit (input : Ptr) : SolanaM Unit := do
  let (pair, pos, _, _) ← ownPositionFix input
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
def fixMerge (input : Ptr) : SolanaM Unit := do
  let (pair, pos, owner, ix) ← ownPositionFix input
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
def fixTrade (input : Ptr) : SolanaM Unit := do
  let n ← numAccounts input
  SolanaM.require (n >= 5) Err.invalidInstructionData
  let pair := firstAccount input
  let payer ← AccountView.stepIn pair
  let receiver ← AccountView.stepIn payer
  let payerOwner ← AccountView.stepIn receiver
  let receiverOwner ← AccountView.stepIn payerOwner
  let afterK ← AccountView.stepIn receiverOwner
  let endp ← AccountView.skipIn afterK (n - 5)
  let ixLen ← rawLoadU64 endp
  let ixPtr := endp + 8
  let ix : LeanSVM.ByteSlice := { ptr := ixPtr, len := ixLen }
  let progId := ixPtr + ixLen
  SolanaM.require (ix.len >= 18) Err.invalidInstructionData
  recOk pair progId Pair.size PAIR_MAGIC
  recOk payer progId Position.size POSITION_MAGIC
  recOk receiver progId Position.size POSITION_MAGIC
  Core.checkSigner payerOwner
  Core.checkSigner receiverOwner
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
def fixSettle (input : Ptr) : SolanaM Unit := do
  let n ← numAccounts input
  SolanaM.require (n >= 2) Err.notEnoughAccountKeys
  let pair := firstAccount input
  let prop ← AccountView.stepIn pair
  let afterK ← AccountView.stepIn prop
  let endp ← AccountView.skipIn afterK (n - 2)
  let ixLen ← rawLoadU64 endp
  let ixPtr := endp + 8
  let _ix : LeanSVM.ByteSlice := { ptr := ixPtr, len := ixLen }
  let progId := ixPtr + ixLen
  recOk pair progId Pair.size PAIR_MAGIC
  recOk prop progId Proposal.size PROP_MAGIC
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
def fixRedeem (input : Ptr) : SolanaM Unit := do
  let (pair, pos, owner, _) ← ownPositionFix input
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
def fixVeto (input : Ptr) : SolanaM Unit := do
  let n ← numAccounts input
  SolanaM.require (n >= 3) Err.notEnoughAccountKeys
  let veto := firstAccount input
  let orig ← AccountView.stepIn veto
  let realm ← AccountView.stepIn orig
  let afterK ← AccountView.stepIn realm
  let endp ← AccountView.skipIn afterK (n - 3)
  let ixLen ← rawLoadU64 endp
  let ixPtr := endp + 8
  let _ix : LeanSVM.ByteSlice := { ptr := ixPtr, len := ixLen }
  let progId := ixPtr + ixLen
  recOk veto progId Proposal.size PROP_MAGIC
  recOk orig progId Proposal.size PROP_MAGIC
  recOk realm progId Realm.size REALM_MAGIC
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


def ncPropose (input : Ptr) : SolanaM Unit := do
  let n ← numAccounts input
  SolanaM.require (n >= 6) Err.invalidInstructionData
  let realm := firstAccount input
  let prop ← AccountView.stepIn realm
  let dec ← AccountView.stepIn prop
  let pair ← AccountView.stepIn dec
  let passM ← AccountView.stepIn pair
  let failM ← AccountView.stepIn passM
  let afterK ← AccountView.stepIn failM
  let endp ← AccountView.skipIn afterK (n - 6)
  let ixLen ← rawLoadU64 endp
  let ixPtr := endp + 8
  let ix : LeanSVM.ByteSlice := { ptr := ixPtr, len := ixLen }
  let progId := ixPtr + ixLen
  SolanaM.require (ix.len >= 99) Err.invalidInstructionData
  recOk realm progId Realm.size REALM_MAGIC
  SolanaM.require (← AccountView.isWritable realm) Err.invalidAccountData
  freshOk prop progId Proposal.size
  freshOk dec progId Decision.size
  freshOk pair progId Pair.size
  let rData := AccountView.dataPtr realm
  let pData := AccountView.dataPtr prop
  let dData := AccountView.dataPtr dec
  let qData := AccountView.dataPtr pair
  let pm := AccountView.dataPtr passM
  let fm := AccountView.dataPtr failM
  marketOk passM (rData + Realm.marketProgramOff)
  marketOk failM (rData + Realm.marketProgramOff)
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
  let now ← AccountView.lamports pair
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


def ncObserve (input : Ptr) : SolanaM Unit := do
  let n ← numAccounts input
  SolanaM.require (n >= 6) Err.notEnoughAccountKeys
  let prop := firstAccount input
  let dec ← AccountView.stepIn prop
  let realm ← AccountView.stepIn dec
  let pair ← AccountView.stepIn realm
  let passM ← AccountView.stepIn pair
  let failM ← AccountView.stepIn passM
  let afterK ← AccountView.stepIn failM
  let endp ← AccountView.skipIn afterK (n - 6)
  let ixLen ← rawLoadU64 endp
  let ixPtr := endp + 8
  let _ix : LeanSVM.ByteSlice := { ptr := ixPtr, len := ixLen }
  let progId := ixPtr + ixLen
  recOk prop progId Proposal.size PROP_MAGIC
  recOk dec progId Decision.size DECISION_MAGIC
  recOk realm progId Realm.size REALM_MAGIC
  recOk pair progId Pair.size PAIR_MAGIC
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
  marketOk passM (qData + Pair.coreProgramOff)
  marketOk failM (qData + Pair.coreProgramOff)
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
  let now ← AccountView.lamports pair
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


@[inline] def opOf (input : Ptr) : SolanaM UInt8 := do
  let n ← numAccounts input
  SolanaM.require (n >= 1) Err.notEnoughAccountKeys
  let after0 ← AccountView.stepIn (firstAccount input)
  let endp ← AccountView.skipIn after0 (n - 1)
  let ixLen ← rawLoadU64 endp
  SolanaM.require (ixLen >= 1) Err.invalidInstructionData
  loadU8 (endp + 8) 0

/-- the seven handlers that never read the clock -/
def dispatch7 (input : Ptr) : SolanaM Unit := do
  let op ← opOf input
  if op == 7 then fixJoin input else if op == 8 then fixSplit input else if op == 9 then fixMerge input
  else if op == 10 then fixTrade input else if op == 11 then fixSettle input else if op == 12 then fixRedeem input
  else if op == 13 then fixVeto input else SolanaM.fail PErr.badOp

/-- those seven and ops 3 and 4 with the clock read swapped for a plain header read: NOT the real program -/
def dispatch9NoClock (input : Ptr) : SolanaM Unit := do
  let op ← opOf input
  if op == 3 then ncPropose input else if op == 4 then ncObserve input
  else if op == 7 then fixJoin input else if op == 8 then fixSplit input else if op == 9 then fixMerge input
  else if op == 10 then fixTrade input else if op == 11 then fixSettle input else if op == 12 then fixRedeem input
  else if op == 13 then fixVeto input else SolanaM.fail PErr.badOp

/-- all eleven, the real clock: what a fixed whole program would be -/
def dispatch11 (input : Ptr) : SolanaM Unit := do
  let op ← opOf input
  if op == 0 then PercChain.handleOpenRealm input else if op == 3 then fixPropose input else if op == 4 then fixObserve input
  else if op == 5 then PercChain.handleFinalize input
  else if op == 7 then fixJoin input else if op == 8 then fixSplit input else if op == 9 then fixMerge input
  else if op == 10 then fixTrade input else if op == 11 then fixSettle input else if op == 12 then fixRedeem input
  else if op == 13 then fixVeto input else SolanaM.fail PErr.badOp
end CoreFix
end PercChain

run_cmd do
  for n in [``PercChain.CoreFix.fixJoin, ``PercChain.CoreFix.fixSplit, ``PercChain.CoreFix.fixMerge, ``PercChain.CoreFix.fixTrade,
            ``PercChain.CoreFix.fixSettle, ``PercChain.CoreFix.fixRedeem, ``PercChain.CoreFix.fixVeto,
            ``PercChain.CoreFix.fixObserve, ``PercChain.CoreFix.fixPropose, ``PercChain.CoreFix.ncObserve, ``PercChain.CoreFix.ncPropose,
            ``PercChain.CoreFix.dispatch7, ``PercChain.CoreFix.dispatch9NoClock, ``PercChain.CoreFix.dispatch11] do
    match diagnoseStrict (← getEnv) n with
    | .error _ => logInfo m!"{n}: NOT COMPILABLE"
    | .ok r =>
      match certifyReadBounds r.optProg with
      | some c => logInfo m!"{n}: PASS minSlots={c.minSlots}"
      | none => logInfo m!"{n}: NOT CERTIFIED"; why n
