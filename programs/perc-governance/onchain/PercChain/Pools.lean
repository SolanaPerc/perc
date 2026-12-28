import LeanSVM.Verify.TypedStruct
import LeanSVM.Verify.TypedMath
import LeanSVM.CPI
import LeanSVM.Token2022
import PercChain.Core
import PercChain.PoolsLayout
import PercChain.Walk
import PercGov.ConditionalMachine
import PercGov.Earned

/-!
# A pool for each side, on Solana

The handlers of `PercChain.Pools.dispatch` (`PoolsProgram.lean`). They are the rules of `PercGov/Pool.lean` and
`PercGov/PoolMarket.lean` written against accounts: a proposal has one `Book`, which holds a vault for the governed
coin and a vault for money (two classic SPL token accounts owned by an address of this program), the two pools, and
the price each pool had before the current slot. Nobody names a price anywhere in this file.

Like `Core.lean`, these handlers are written directly against the accounts and have NO proofs about what they do to
accounts. What is proved is in `PercGov`: the pool arithmetic on natural numbers, and the decision
(`PercGov.M64.observe`, `M64.decided`). The program computes `coin * x / (money + x)` with the toolkit's 128-bit
`Math.mulDiv64`; that this is the rules' `outFor` is the toolkit's statement about `mulDiv64`, not a theorem here.

Smaller than the rules in two places, on purpose: liquidity comes in once, from whoever opens the proposal, and is
that one owner's (no shares).
-/
set_option autoImplicit false

namespace PercChain

open LeanSVM LeanSVM.Verify

namespace Pools

open LeanSVM.Input

def checkRec (acc : AccountView) (progId : Ptr) (size : UInt64) (magic : UInt32) : SolanaM Unit := do
  AccountView.requireNonDup acc PErr.aliased
  SolanaM.require (← pubkeyEq (AccountView.ownerPtr acc) progId) Err.illegalOwner
  SolanaM.require ((← AccountView.dataLen acc) == size) Err.invalidAccountData
  SolanaM.require ((← loadU32 (AccountView.dataPtr acc) 0) == magic) PErr.badMagic

def checkFresh (acc : AccountView) (progId : Ptr) (size : UInt64) : SolanaM Unit := do
  AccountView.requireNonDup acc PErr.aliased
  SolanaM.require (← AccountView.isWritable acc) Err.invalidAccountData
  SolanaM.require (← AccountView.isSigner acc) Err.missingRequiredSignature
  SolanaM.require (← pubkeyEq (AccountView.ownerPtr acc) progId) Err.illegalOwner
  SolanaM.require ((← AccountView.dataLen acc) == size) Err.invalidAccountData
  SolanaM.require ((← loadU32 (AccountView.dataPtr acc) 0) == 0) Err.accountAlreadyInitialized

/-- `checkRec`, with the size check repeated where the read-bounds checker sees it. -/
@[inline] def recOk (acc : AccountView) (progId : Ptr) (size : UInt64) (magic : UInt32) : SolanaM Unit := do
  checkRec acc progId size magic
  SolanaM.require ((← AccountView.dataLen acc) == size) Err.invalidAccountData

@[inline] def freshOk (acc : AccountView) (progId : Ptr) (size : UInt64) : SolanaM Unit := do
  checkFresh acc progId size
  SolanaM.require ((← AccountView.dataLen acc) == size) Err.invalidAccountData

def checkSigner (acc : AccountView) : SolanaM Unit := do
  AccountView.requireNonDup acc PErr.aliased
  SolanaM.require (← AccountView.isSigner acc) Err.missingRequiredSignature

/-- The classic SPL Token program, and nothing else: a token with transfer fees would deliver less than was sent. -/
def checkTokenProg (tok : AccountView) : SolanaM Unit := do
  AccountView.requireNonDup tok PErr.aliased
  SolanaM.require (← Token2022.keyIsSplToken (AccountView.keyPtr tok)) Err.incorrectProgramId

/-- A classic SPL token account (165 bytes) of `mint`, in use, with nobody else allowed to move or close it. -/
def checkTokenAccount (acc mint : AccountView) : SolanaM Unit := do
  AccountView.requireNonDup acc PErr.aliased
  SolanaM.require (← AccountView.isWritable acc) Err.invalidAccountData
  SolanaM.require (← Token2022.keyIsSplToken (AccountView.ownerPtr acc)) PErr.badVault
  SolanaM.require ((← AccountView.dataLen acc) == 165) PErr.badVault
  let d := AccountView.dataPtr acc
  SolanaM.require (← pubkeyEq d (AccountView.keyPtr mint)) PErr.badVault
  SolanaM.require ((← loadU8 d 108) == 1) PErr.badVault

/-- A vault at opening: a token account of `mint` that only `authority` can move, empty, with no delegate and no
close authority. -/
def checkNewVault (vault mint authority : AccountView) : SolanaM Unit := do
  checkTokenAccount vault mint
  let d := AccountView.dataPtr vault
  SolanaM.require (← pubkeyEq (d + 32) (AccountView.keyPtr authority)) PErr.badVault
  SolanaM.require ((← loadU64 d 64) == 0) PErr.badVault
  SolanaM.require ((← loadU32 d 72) == 0) PErr.badVault
  SolanaM.require ((← loadU32 d 129) == 0) PErr.badVault

/-- A classic SPL mint (82 bytes). Returns its decimals. -/
def checkMint (mint : AccountView) : SolanaM UInt8 := do
  AccountView.requireNonDup mint PErr.aliased
  SolanaM.require (← Token2022.keyIsSplToken (AccountView.ownerPtr mint)) PErr.badVault
  SolanaM.require ((← AccountView.dataLen mint) == 82) PErr.badVault
  loadU8 (AccountView.dataPtr mint) 44

/-- The price of a pool, money per coin with six decimals, kept inside what governance counts: at least 1, at most
2^24. Never refuses, so a price out of range cannot stop anybody from trading the pool back. -/
def markOf (coin money : UInt64) : SolanaM UInt64 := do
  if coin == 0 then return 1
  if coin < 1048576 && money >= 1099511627776 then return PercGov.CAP64
  let p ← Math.mulDiv64 money POOL_SCALE coin
  if p > PercGov.CAP64 then return PercGov.CAP64
  if p == 0 then return 1
  return p

def isZeroKey (p : Ptr) : SolanaM Bool := do
  return (← loadU64 p 0) == 0 && (← loadU64 p 8) == 0 && (← loadU64 p 16) == 0 && (← loadU64 p 24) == 0

/-- The mark of a reference market, or 0 when it cannot be used now: not a 464-byte "MKTP" account, not active, or a
price older than the market's own limit. Whose account it is, is checked by the caller. -/
def refMark (acc : AccountView) (now : UInt64) : SolanaM UInt64 := do
  if (← AccountView.dataLen acc) != PercolatorMarket.size then return 0
  let d := AccountView.dataPtr acc
  if (← loadU32 d 0) != CORE_MARKET_MAGIC then return 0
  if (← PercolatorMarket.get_status d) != 0 then return 0
  let slot ← PercolatorMarket.get_lastOracleSlot d
  if slot > now then return 0
  if now - slot > (← PercolatorMarket.get_maxStaleness d) then return 0
  PercolatorMarket.get_markPrice d

/-- `Pool.touch`: the first thing in a new slot is to write down the price each pool has. -/
@[inline] def touchAt (bData : Ptr) (now : UInt64) : SolanaM Unit := do
  if (← Book.get_seen bData) < now then
    Book.set_passMark bData (← markOf (← Book.get_passCoin bData) (← Book.get_passMoney bData))
    Book.set_failMark bData (← markOf (← Book.get_failCoin bData) (← Book.get_failMoney bData))
    Book.set_seen bData now

/-- Op 20. Open a proposal with its two pools. Accounts: `realm` (writable), `proposal`, `decision`, `book` (three
unused accounts of this program that sign), `coinMint`, `moneyMint`, `coinVault`, `moneyVault` (two empty token
accounts that only `authority` can move), `authority` (this program's address for the book: seeds "PGBK", the book's
key, `bump`), `lp` (signs), `lpCoin`, `lpMoney` (the lp's token accounts), the token program, `depth` (the realm's depth record), `reference` (the
realm's reference market; any account if the realm has none).
Data: `[20, actionKind, targetKind, newValue : u64, targetKey : 32, receiptProgram : 32, coin : u64, money : u64,
bump]`. The lp pays `coin` and `money` into the vaults; each pool starts with `coin` and `money` claims of its side,
and both readings start at the pools' price. Refused if `money` is under the depth record's minimum; a pool under its
`deepMoney` is decided with the extra margin (`PercGov.marginFor64`). -/
def handleOpen (input : Ptr) : SolanaM Unit := do
  let (n, realm, ix, progId) ← parseIxOnly input
  SolanaM.require (n >= 15 && ix.len >= 92) Err.invalidInstructionData
  let prop ← AccountView.nextCursor realm
  let dec ← AccountView.nextCursor prop
  let book ← AccountView.nextCursor dec
  let coinMint ← AccountView.nextCursor book
  let moneyMint ← AccountView.nextCursor coinMint
  let coinVault ← AccountView.nextCursor moneyMint
  let moneyVault ← AccountView.nextCursor coinVault
  let authority ← AccountView.nextCursor moneyVault
  let lp ← AccountView.nextCursor authority
  let lpCoin ← AccountView.nextCursor lp
  let lpMoney ← AccountView.nextCursor lpCoin
  let tok ← AccountView.nextCursor lpMoney
  let depth ← AccountView.nextCursor tok
  let reference ← AccountView.nextCursor depth
  checkRec realm progId Realm.size REALM_MAGIC
  checkRec depth progId Depth.size DEPTH_MAGIC
  SolanaM.require (← AccountView.isWritable realm) Err.invalidAccountData
  checkFresh prop progId Proposal.size
  checkFresh dec progId Decision.size
  checkFresh book progId Book.size
  checkTokenProg tok
  let coinDec ← checkMint coinMint
  let moneyDec ← checkMint moneyMint
  SolanaM.require (!(← pubkeyEq (AccountView.keyPtr coinMint) (AccountView.keyPtr moneyMint))) PErr.badParams
  AccountView.requireNonDup authority PErr.aliased
  checkSigner lp
  checkNewVault coinVault coinMint authority
  checkNewVault moneyVault moneyMint authority
  checkTokenAccount lpCoin coinMint
  checkTokenAccount lpMoney moneyMint
  let kind ← loadU8 ix.ptr 1
  let targetKind ← loadU8 ix.ptr 2
  let newValue ← loadU64 ix.ptr 3
  let coin ← loadU64 ix.ptr 75
  let money ← loadU64 ix.ptr 83
  let bump ← loadU8 ix.ptr 91
  SolanaM.require (kind <= 3 && coin > 0 && money > 0) PErr.badParams
  -- The vaults' authority is this program's address for this book, so only this program can move them.
  let sbuf ← stackAlloc 88
  storeU32 sbuf 0 BOOK_MAGIC
  storeU8 sbuf 4 bump
  storeU64 sbuf 8 sbuf
  storeU64 sbuf 16 4
  storeU64 sbuf 24 (AccountView.keyPtr book)
  storeU64 sbuf 32 32
  storeU64 sbuf 40 (sbuf + 4)
  storeU64 sbuf 48 1
  let rc ← createProgramAddress (sbuf + 8) 3 progId (sbuf + 56)
  SolanaM.require (rc == 0) PErr.badVault
  SolanaM.require (← pubkeyEq (sbuf + 56) (AccountView.keyPtr authority)) PErr.badVault
  let rData := AccountView.dataPtr realm
  let pData := AccountView.dataPtr prop
  let dData := AccountView.dataPtr dec
  let bData := AccountView.dataPtr book
  let margin ← Realm.get_marginBps rData
  let step ← Realm.get_step rData
  let period ← Realm.get_periodSlots rData
  let number ← Realm.get_nextProposalId rData
  SolanaM.require (margin <= 10000 && step <= PercGov.CAP64 && period <= PercGov.CAP64) PErr.badRule
  -- The realm's one depth record: its money, a pool deep enough, and the margin a thin pool is decided with.
  let qData := AccountView.dataPtr depth
  SolanaM.require (← pubkeyEq (rData + Realm.marketProgramOff) (AccountView.keyPtr depth)) PErr.tooThin
  Depth.require_moneyMint qData (AccountView.keyPtr moneyMint) PErr.tooThin
  SolanaM.require (money >= (← Depth.get_minMoney qData)) PErr.tooThin
  let extra ← Depth.get_thinBps qData
  SolanaM.require (extra <= 10000 - margin) PErr.badRule
  let decideMargin := PercGov.marginFor64 margin extra (← Depth.get_deepMoney qData) money
  let feeBps ← Depth.get_feeBps qData
  SolanaM.require (feeBps <= 1000) PErr.badRule
  let price ← markOf coin money
  let now ← getClockSlot
  -- The realm's reference market, if it has one: this account, of that program, with a usable price now.
  let refOpen ← if (← isZeroKey (qData + Depth.refMarketOff)) then pure (0 : UInt64) else do
    AccountView.requireNonDup reference PErr.aliased
    SolanaM.require (← pubkeyEq (qData + Depth.refMarketOff) (AccountView.keyPtr reference)) PErr.badRef
    SolanaM.require (← pubkeyEq (qData + Depth.refProgramOff) (AccountView.ownerPtr reference)) PErr.badRef
    let mark ← refMark reference now
    SolanaM.require (mark > 0) PErr.badRef
    pure mark
  let votingEnd ← checkedAdd64 now period
  let nextNumber ← checkedAdd64 number 1
  CPI.tokenTransferChecked tok lpCoin coinMint coinVault lp coin coinDec
  CPI.tokenTransferChecked tok lpMoney moneyMint moneyVault lp money moneyDec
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
  Decision.copy_passMarket dData (AccountView.keyPtr book)
  Decision.copy_failMarket dData (AccountView.keyPtr book)
  storeU64 bData 0 BOOK_MAGIC.toUInt64
  Book.set_bump bData bump
  Book.set_coinDec bData coinDec
  Book.set_moneyDec bData moneyDec
  Book.copy_proposal bData (AccountView.keyPtr prop)
  Book.copy_coinMint bData (AccountView.keyPtr coinMint)
  Book.copy_moneyMint bData (AccountView.keyPtr moneyMint)
  Book.copy_coinVault bData (AccountView.keyPtr coinVault)
  Book.copy_moneyVault bData (AccountView.keyPtr moneyVault)
  Book.copy_lp bData (AccountView.keyPtr lp)
  Book.copy_authority bData (AccountView.keyPtr authority)
  Book.set_coinTotal bData coin
  Book.set_moneyTotal bData money
  Book.set_passCoin bData coin
  Book.set_passMoney bData money
  Book.set_failCoin bData coin
  Book.set_failMoney bData money
  Book.set_passMark bData price
  Book.set_failMark bData price
  Book.set_seen bData now
  Book.set_opened bData price
  Book.set_endSlot bData votingEnd
  Book.set_marginBps bData decideMargin
  Book.set_refOpen bData refOpen
  Book.set_benchLast bData price
  Book.set_benchAcc bData 0
  Book.copy_refMarket bData (qData + Depth.refMarketOff)
  Book.set_passBurned bData 0
  Book.set_failBurned bData 0
  Book.set_feeBps bData feeBps
  Book.set_minBurn bData (← Depth.get_minBurn qData)

/-- Op 21. Open a stake in a book. Accounts: `stake` (an unused account of this program that signs), `book`, `owner`
(signs). Data: `[21]`. -/
def handleJoin (input : Ptr) : SolanaM Unit := do
  let n ← numAccounts input
  SolanaM.require (n >= 3) Err.notEnoughAccountKeys
  let stake := firstAccount input
  let book ← AccountView.stepIn stake
  let owner ← AccountView.stepIn book
  let afterK ← AccountView.stepIn owner
  let endp ← AccountView.skipIn afterK (n - 3)
  let ixLen ← rawLoadU64 endp
  let progId := endp + 8 + ixLen
  freshOk stake progId Stake.size
  recOk book progId Book.size BOOK_MAGIC
  checkSigner owner
  let sData := AccountView.dataPtr stake
  SolanaM.require ((← Book.get_outcome (AccountView.dataPtr book)) == 0) PErr.notOpen
  storeU64 sData 0 STAKE_MAGIC.toUInt64
  Stake.copy_book sData (AccountView.keyPtr book)
  Stake.copy_owner sData (AccountView.keyPtr owner)
  Stake.set_passCoin sData 0
  Stake.set_failCoin sData 0
  Stake.set_passMoney sData 0
  Stake.set_failMoney sData 0

/-- The book and one stake of it whose owner signs. Returns `(n, book, stake, owner, ix)`. -/
@[inline] def ownStake (input : Ptr) : SolanaM (UInt64 × AccountView × AccountView × AccountView × LeanSVM.ByteSlice) := do
  let (n, book, ix, progId) ← parseIxOnly input
  SolanaM.require (n >= 3) Err.notEnoughAccountKeys
  let stake ← AccountView.nextCursor book
  let owner ← AccountView.nextCursor stake
  checkRec book progId Book.size BOOK_MAGIC
  checkRec stake progId Stake.size STAKE_MAGIC
  checkSigner owner
  SolanaM.require (← AccountView.isWritable book) Err.invalidAccountData
  SolanaM.require (← AccountView.isWritable stake) Err.invalidAccountData
  Stake.require_book (AccountView.dataPtr stake) (AccountView.keyPtr book) PErr.wrongDecision
  Stake.require_owner (AccountView.dataPtr stake) (AccountView.keyPtr owner) PErr.badParams
  return (n, book, stake, owner, ix)

/-- The mint and the vault of `kind` are the book's, and the token account `mine` is of that mint. Returns the
decimals. -/
def checkKind (bData : Ptr) (kind : UInt8) (mine mint vault : AccountView) : SolanaM UInt8 := do
  SolanaM.require (kind == COIN_KIND || kind == MONEY_KIND) PErr.badParams
  AccountView.requireNonDup mint PErr.aliased
  checkTokenAccount mine mint
  checkTokenAccount vault mint
  if kind == COIN_KIND then
    Book.require_coinMint bData (AccountView.keyPtr mint) PErr.badVault
    Book.require_coinVault bData (AccountView.keyPtr vault) PErr.badVault
    Book.get_coinDec bData
  else
    Book.require_moneyMint bData (AccountView.keyPtr mint) PErr.badVault
    Book.require_moneyVault bData (AccountView.keyPtr vault) PErr.badVault
    Book.get_moneyDec bData

/-- Pay `x` of `kind` out of the book's vault, signed with the book's address. -/
def payOut (book tok vault mint dest authority : AccountView) (x : UInt64) (dec : UInt8) : SolanaM Unit := do
  let bData := AccountView.dataPtr book
  AccountView.requireNonDup authority PErr.aliased
  Book.require_authority bData (AccountView.keyPtr authority) PErr.badVault
  if x != 0 then
    CPI.tokenTransferCheckedSigned tok vault mint dest authority x dec BOOK_MAGIC (AccountView.keyPtr book)
      (← Book.get_bump bData)

/-- Op 22. Put coin or money in. Accounts: `book`, `stake` (writable), `owner` (signs), the owner's token account,
the mint, the book's vault of that kind, the token program. Data: `[22, kind, x : u64]`. `x` moves into the vault
and the stake gets `x` of that kind on the pass side and on the fail side (`Conditional.Step.split`). -/
def handleDeposit (input : Ptr) : SolanaM Unit := do
  let (n, book, stake, owner, ix) ← ownStake input
  SolanaM.require (n >= 7 && ix.len >= 10) Err.invalidInstructionData
  let mine ← AccountView.nextCursor owner
  let mint ← AccountView.nextCursor mine
  let vault ← AccountView.nextCursor mint
  let tok ← AccountView.nextCursor vault
  let bData := AccountView.dataPtr book
  let sData := AccountView.dataPtr stake
  SolanaM.require ((← Book.get_outcome bData) == 0) PErr.notOpen
  let kind ← loadU8 ix.ptr 1
  let x ← loadU64 ix.ptr 2
  checkTokenProg tok
  let dec ← checkKind bData kind mine mint vault
  SolanaM.require (x > 0) PErr.badParams
  if kind == COIN_KIND then
    Book.set_coinTotal bData (← checkedAdd64 (← Book.get_coinTotal bData) x)
    Stake.set_passCoin sData (← checkedAdd64 (← Stake.get_passCoin sData) x)
    Stake.set_failCoin sData (← checkedAdd64 (← Stake.get_failCoin sData) x)
  else
    Book.set_moneyTotal bData (← checkedAdd64 (← Book.get_moneyTotal bData) x)
    Stake.set_passMoney sData (← checkedAdd64 (← Stake.get_passMoney sData) x)
    Stake.set_failMoney sData (← checkedAdd64 (← Stake.get_failMoney sData) x)
  CPI.tokenTransferChecked tok mine mint vault owner x dec

/-- Op 23. Take coin or money out while the proposal is open. Accounts as op 22, with the book's address before the
token program. Data: `[23, kind, x : u64]`. `x` of that kind is given back on BOTH sides and `x` leaves the vault
(`Conditional.Step.merge`): whoever holds a whole set holds money. -/
def handleWithdraw (input : Ptr) : SolanaM Unit := do
  let (n, book, stake, owner, ix) ← ownStake input
  SolanaM.require (n >= 8 && ix.len >= 10) Err.invalidInstructionData
  let mine ← AccountView.nextCursor owner
  let mint ← AccountView.nextCursor mine
  let vault ← AccountView.nextCursor mint
  let authority ← AccountView.nextCursor vault
  let tok ← AccountView.nextCursor authority
  let bData := AccountView.dataPtr book
  let sData := AccountView.dataPtr stake
  SolanaM.require ((← Book.get_outcome bData) == 0) PErr.notOpen
  let kind ← loadU8 ix.ptr 1
  let x ← loadU64 ix.ptr 2
  checkTokenProg tok
  let dec ← checkKind bData kind mine mint vault
  if kind == COIN_KIND then
    Book.set_coinTotal bData (← checkedSub64 (← Book.get_coinTotal bData) x PErr.insufficient)
    Stake.set_passCoin sData (← checkedSub64 (← Stake.get_passCoin sData) x PErr.insufficient)
    Stake.set_failCoin sData (← checkedSub64 (← Stake.get_failCoin sData) x PErr.insufficient)
  else
    Book.set_moneyTotal bData (← checkedSub64 (← Book.get_moneyTotal bData) x PErr.insufficient)
    Stake.set_passMoney sData (← checkedSub64 (← Stake.get_passMoney sData) x PErr.insufficient)
    Stake.set_failMoney sData (← checkedSub64 (← Stake.get_failMoney sData) x PErr.insufficient)
  payOut book tok vault mint mine authority x dec

/-- Op 24. Trade with the pool of one side. Accounts: `book`, `stake` (writable), `owner` (signs), the Clock sysvar.
Data: `[24, side, way, x : u64, least : u64]`. `way` 1 pays `x` money of that side and takes coin, `way` 2 pays `x`
coin and takes money; what comes out is `out * x / (in + x)` rounded down (`Pool.outFor`), and less than `least` is
refused. A buy pays the book's fee out of `x`, rounded up; the fee is added to that side's `burned` and is nobody's
claim from then on. Only claims of that one side move, between the stake and the pool; no vault is touched. The pool's price is
written down first if this is a new slot, so this trade cannot move this slot's reading. -/
def handleSwap (input : Ptr) : SolanaM Unit := do
  let n ← numAccounts input
  SolanaM.require (n >= 4) Err.notEnoughAccountKeys
  let book := firstAccount input
  let stake ← AccountView.stepIn book
  let owner ← AccountView.stepIn stake
  let clock ← AccountView.stepIn owner
  let afterK ← AccountView.stepIn clock
  let endp ← AccountView.skipIn afterK (n - 4)
  let ixLen ← rawLoadU64 endp
  let ixPtr := endp + 8
  let progId := ixPtr + ixLen
  SolanaM.require (ixLen >= 19) Err.invalidInstructionData
  recOk book progId Book.size BOOK_MAGIC
  recOk stake progId Stake.size STAKE_MAGIC
  checkSigner owner
  SolanaM.require (← AccountView.isWritable book) Err.invalidAccountData
  SolanaM.require (← AccountView.isWritable stake) Err.invalidAccountData
  let bData := AccountView.dataPtr book
  let sData := AccountView.dataPtr stake
  Stake.require_book sData (AccountView.keyPtr book) PErr.wrongDecision
  Stake.require_owner sData (AccountView.keyPtr owner) PErr.badParams
  SolanaM.require ((← Book.get_outcome bData) == 0) PErr.notOpen
  let side ← loadU8 ixPtr 1
  let way ← loadU8 ixPtr 2
  let x ← loadU64 ixPtr 3
  let least ← loadU64 ixPtr 11
  SolanaM.require (side == PASS_SIDE || side == FAIL_SIDE) PErr.badParams
  SolanaM.require ((way == 1 || way == 2) && x > 0) PErr.badParams
  let now ← clockSlot clock
  touchAt bData now
  -- Nobody trades from the end of the period on: what the pools hold then is the close that op 29 reads.
  SolanaM.require (now < (← Book.get_endSlot bData)) PErr.closed
  let poolCoin ← if side == PASS_SIDE then Book.get_passCoin bData else Book.get_failCoin bData
  let poolMoney ← if side == PASS_SIDE then Book.get_passMoney bData else Book.get_failMoney bData
  let myCoin ← if side == PASS_SIDE then Stake.get_passCoin sData else Stake.get_failCoin sData
  let myMoney ← if side == PASS_SIDE then Stake.get_passMoney sData else Stake.get_failMoney sData
  SolanaM.require (poolCoin > 0 && poolMoney > 0) PErr.emptyPool
  if way == 1 then
    -- The fee of a buy, rounded up (`PercGov.fee`): `x - x * (10000 - feeBps) / 10000`. The buyer pays `x`, the pool
    -- gets the rest, and the fee becomes a claim of nobody on this side.
    let rest ← Math.mulDiv64 x (10000 - (← Book.get_feeBps bData)) 10000
    let fee := x - rest
    let moneyIn ← checkedAdd64 poolMoney rest
    let out ← Math.mulDiv64 poolCoin rest moneyIn
    SolanaM.require (out >= least && out < poolCoin) PErr.slippage
    let myMoney' ← checkedSub64 myMoney x PErr.insufficient
    let myCoin' ← checkedAdd64 myCoin out
    if side == PASS_SIDE then
      Book.set_passCoin bData (poolCoin - out)
      Book.set_passMoney bData moneyIn
      Book.set_passBurned bData (← checkedAdd64 (← Book.get_passBurned bData) fee)
      Stake.set_passCoin sData myCoin'
      Stake.set_passMoney sData myMoney'
    else
      Book.set_failCoin bData (poolCoin - out)
      Book.set_failMoney bData moneyIn
      Book.set_failBurned bData (← checkedAdd64 (← Book.get_failBurned bData) fee)
      Stake.set_failCoin sData myCoin'
      Stake.set_failMoney sData myMoney'
  else
    let coinIn ← checkedAdd64 poolCoin x
    let out ← Math.mulDiv64 poolMoney x coinIn
    SolanaM.require (out >= least && out < poolMoney) PErr.slippage
    let myCoin' ← checkedSub64 myCoin x PErr.insufficient
    let myMoney' ← checkedAdd64 myMoney out
    if side == PASS_SIDE then
      Book.set_passCoin bData coinIn
      Book.set_passMoney bData (poolMoney - out)
      Stake.set_passCoin sData myCoin'
      Stake.set_passMoney sData myMoney'
    else
      Book.set_failCoin bData coinIn
      Book.set_failMoney bData (poolMoney - out)
      Stake.set_failCoin sData myCoin'
      Stake.set_failMoney sData myMoney'

/-- Op 25. Read the two pools of an open proposal. Accounts: `proposal`, `decision` (writable), `realm`, `book`
(writable), the realm's reference market (any account if it has none), the Clock sysvar. Data: `[25]`. Nobody has to sign. The handler writes down the pools' prices if this is a new slot, then
computes `PercGov.M64.observe` with the two prices the pools had BEFORE this slot. -/
def handleObserve (input : Ptr) : SolanaM Unit := do
  let n ← numAccounts input
  SolanaM.require (n >= 6) Err.notEnoughAccountKeys
  let prop := firstAccount input
  let dec ← AccountView.stepIn prop
  let realm ← AccountView.stepIn dec
  let book ← AccountView.stepIn realm
  let reference ← AccountView.stepIn book
  let clock ← AccountView.stepIn reference
  let afterK ← AccountView.stepIn clock
  let endp ← AccountView.skipIn afterK (n - 6)
  let ixLen ← rawLoadU64 endp
  let progId := endp + 8 + ixLen
  recOk prop progId Proposal.size PROP_MAGIC
  recOk dec progId Decision.size DECISION_MAGIC
  recOk realm progId Realm.size REALM_MAGIC
  recOk book progId Book.size BOOK_MAGIC
  SolanaM.require (← AccountView.isWritable dec) Err.invalidAccountData
  SolanaM.require (← AccountView.isWritable book) Err.invalidAccountData
  let pData := AccountView.dataPtr prop
  let dData := AccountView.dataPtr dec
  let rData := AccountView.dataPtr realm
  let bData := AccountView.dataPtr book
  Proposal.require_realm pData (AccountView.keyPtr realm) PErr.realmMismatch
  Decision.require_proposal dData (AccountView.keyPtr prop) PErr.wrongDecision
  Book.require_proposal bData (AccountView.keyPtr prop) PErr.wrongDecision
  SolanaM.require ((← Proposal.get_passed pData) == 0) PErr.notOpen
  let now ← clockSlot clock
  touchAt bData now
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
  let out := m.observe rule now (← Book.get_passMark bData) (← Book.get_failMark bData)
  Decision.set_seen dData out.seen
  Decision.set_slots dData out.slots
  Decision.set_passLast dData out.passLast
  Decision.set_passAcc dData out.passAcc
  Decision.set_failLast dData out.failLast
  Decision.set_failAcc dData out.failAcc
  -- The rebased opening price: the slots just counted are counted at the last one, like the two prices, and a
  -- counted step takes a new one from the reference. A reference that cannot be used gives no relief.
  let benchLast ← Book.get_benchLast bData
  Book.set_benchAcc bData ((← Book.get_benchAcc bData) + benchLast * (out.slots - m.slots))
  let refOpen ← Book.get_refOpen bData
  if refOpen != 0 && out.seen != m.seen then
    AccountView.requireNonDup reference PErr.aliased
    SolanaM.require (← pubkeyEq (bData + Book.refMarketOff) (AccountView.keyPtr reference)) PErr.badRef
    let opened ← Book.get_opened bData
    let mark ← refMark reference now
    if mark == 0 || mark >= refOpen then
      Book.set_benchLast bData opened
    else
      let moved ← Math.mulDiv64 opened mark refOpen
      Book.set_benchLast bData (if moved + 1 < opened then moved + 1 else opened)

/-- Op 30. Write a depth record. Accounts: `depth` (an unused account of this program that signs), `moneyMint`,
`refProgram`, `refMarket`. Data: `[30, minMoney : u64, deepMoney : u64, thinBps : u64, withReference : u8, feeBps : u64, minBurn : u64]`.
`feeBps` (at most 1000, a tenth) is the fee of every buy and `minBurn` the fees a pass has to have cost. With
`withReference = 1` the realm's opening prices follow the mark of `refMarket`, a market of `refProgram`, down. A realm that is opened afterwards names it. -/
def handleDepth (input : Ptr) : SolanaM Unit := do
  let n ← numAccounts input
  SolanaM.require (n >= 4) Err.notEnoughAccountKeys
  let depth := firstAccount input
  let mint ← AccountView.stepIn depth
  let refProgram ← AccountView.stepIn mint
  let refMarket ← AccountView.stepIn refProgram
  let afterK ← AccountView.stepIn refMarket
  let endp ← AccountView.skipIn afterK (n - 4)
  let ixLen ← rawLoadU64 endp
  let ixPtr := endp + 8
  let progId := ixPtr + ixLen
  SolanaM.require (ixLen >= 42) Err.invalidInstructionData
  freshOk depth progId Depth.size
  let _ ← checkMint mint
  SolanaM.require ((← AccountView.dataLen mint) == 82) PErr.badVault
  let least ← loadU64 ixPtr 1
  let deep ← loadU64 ixPtr 9
  let extra ← loadU64 ixPtr 17
  let feeBps ← loadU64 ixPtr 26
  let minBurn ← loadU64 ixPtr 34
  SolanaM.require (least > 0 && least <= deep && extra <= 10000 && feeBps <= 1000) PErr.badRule
  -- A minimum that no fee can ever reach would fail every proposal for good.
  SolanaM.require (minBurn == 0 || feeBps > 0) PErr.badRule
  let qData := AccountView.dataPtr depth
  storeU64 qData 0 DEPTH_MAGIC.toUInt64
  Depth.copy_moneyMint qData (AccountView.keyPtr mint)
  Depth.set_minMoney qData least
  Depth.set_deepMoney qData deep
  Depth.set_thinBps qData extra
  Depth.set_feeBps qData feeBps
  Depth.set_minBurn qData minBurn
  -- Zeroes mean no reference; the record came in as zeroes.
  if (← loadU8 ixPtr 25) == 1 then
    Depth.copy_refProgram qData (AccountView.keyPtr refProgram)
    Depth.copy_refMarket qData (AccountView.keyPtr refMarket)

/-- Op 26. The book takes its outcome from its decided proposal, once. Accounts: `book` (writable), `proposal`.
Data: `[26]`. Nobody has to sign. -/
def handleSettle (input : Ptr) : SolanaM Unit := do
  let n ← numAccounts input
  SolanaM.require (n >= 2) Err.notEnoughAccountKeys
  let book := firstAccount input
  let prop ← AccountView.stepIn book
  let afterK ← AccountView.stepIn prop
  let endp ← AccountView.skipIn afterK (n - 2)
  let ixLen ← rawLoadU64 endp
  let progId := endp + 8 + ixLen
  recOk book progId Book.size BOOK_MAGIC
  recOk prop progId Proposal.size PROP_MAGIC
  SolanaM.require (← AccountView.isWritable book) Err.invalidAccountData
  let bData := AccountView.dataPtr book
  Book.require_proposal bData (AccountView.keyPtr prop) PErr.wrongDecision
  SolanaM.require ((← Book.get_outcome bData) == 0) PErr.notOpen
  let outcome := PercGov.outcome64 (← Proposal.get_passed (AccountView.dataPtr prop))
  SolanaM.require (outcome != 0) PErr.notDecided
  Book.set_outcome bData outcome

/-- Op 27. After the decision a stake is paid its claim of one kind on the side that happened, and both its claims
of that kind are gone. Accounts as op 23. Data: `[27, kind]`. -/
def handleRedeem (input : Ptr) : SolanaM Unit := do
  let (n, book, stake, owner, ix) ← ownStake input
  SolanaM.require (n >= 8 && ix.len >= 2) Err.invalidInstructionData
  let mine ← AccountView.nextCursor owner
  let mint ← AccountView.nextCursor mine
  let vault ← AccountView.nextCursor mint
  let authority ← AccountView.nextCursor vault
  let tok ← AccountView.nextCursor authority
  let bData := AccountView.dataPtr book
  let sData := AccountView.dataPtr stake
  let outcome ← Book.get_outcome bData
  SolanaM.require (outcome != 0) PErr.notDecided
  let kind ← loadU8 ix.ptr 1
  checkTokenProg tok
  let dec ← checkKind bData kind mine mint vault
  if kind == COIN_KIND then
    let pay := PercGov.payout64 outcome (← Stake.get_passCoin sData) (← Stake.get_failCoin sData)
    Book.set_coinTotal bData (← checkedSub64 (← Book.get_coinTotal bData) pay PErr.insufficient)
    Stake.set_passCoin sData 0
    Stake.set_failCoin sData 0
    payOut book tok vault mint mine authority pay dec
  else
    let pay := PercGov.payout64 outcome (← Stake.get_passMoney sData) (← Stake.get_failMoney sData)
    Book.set_moneyTotal bData (← checkedSub64 (← Book.get_moneyTotal bData) pay PErr.insufficient)
    Stake.set_passMoney sData 0
    Stake.set_failMoney sData 0
    payOut book tok vault mint mine authority pay dec

/-- Op 28. After the decision the pools' owner takes what the pool of the side that happened holds, of one kind; the
other pool's claims of that kind are void. Accounts: `book` (writable), `lp` (signs), the lp's token account, the
mint, the book's vault, the book's address, the token program. Data: `[28, kind]`. Before the decision this is
refused: liquidity is locked while the proposal is open. -/
def handleLpRedeem (input : Ptr) : SolanaM Unit := do
  let (n, book, ix, progId) ← parseIxOnly input
  SolanaM.require (n >= 7 && ix.len >= 2) Err.invalidInstructionData
  let lp ← AccountView.nextCursor book
  let mine ← AccountView.nextCursor lp
  let mint ← AccountView.nextCursor mine
  let vault ← AccountView.nextCursor mint
  let authority ← AccountView.nextCursor vault
  let tok ← AccountView.nextCursor authority
  checkRec book progId Book.size BOOK_MAGIC
  checkSigner lp
  SolanaM.require (← AccountView.isWritable book) Err.invalidAccountData
  let bData := AccountView.dataPtr book
  Book.require_lp bData (AccountView.keyPtr lp) PErr.notLp
  let outcome ← Book.get_outcome bData
  SolanaM.require (outcome != 0) PErr.notDecided
  let kind ← loadU8 ix.ptr 1
  checkTokenProg tok
  let dec ← checkKind bData kind mine mint vault
  if kind == COIN_KIND then
    let pay := PercGov.payout64 outcome (← Book.get_passCoin bData) (← Book.get_failCoin bData)
    Book.set_coinTotal bData (← checkedSub64 (← Book.get_coinTotal bData) pay PErr.insufficient)
    Book.set_passCoin bData 0
    Book.set_failCoin bData 0
    payOut book tok vault mint mine authority pay dec
  else
    let pay := PercGov.payout64 outcome (← Book.get_passMoney bData) (← Book.get_failMoney bData)
    Book.set_moneyTotal bData (← checkedSub64 (← Book.get_moneyTotal bData) pay PErr.insufficient)
    Book.set_passMoney bData 0
    Book.set_failMoney bData 0
    payOut book tok vault mint mine authority pay dec

end Pools
end PercChain
