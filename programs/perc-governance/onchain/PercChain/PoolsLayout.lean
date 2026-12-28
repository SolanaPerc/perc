import LeanSVM.Verify.TypedStruct
import LeanSVM.Verify.TypedRecordForm
import LeanSVM.Verify.TypedMath
import PercChain.Layout

/-!
# Records of the program whose prices come from pools

`Book`, `Stake` and `Depth`. Separate from `Pools.lean` so that the decision (`PoolsDecide.lean`) and its proofs can
read the book without the handlers that call the token program.
-/
set_option autoImplicit false

namespace PercChain

abbrev BOOK_MAGIC  : UInt32 := 0x4B424750 -- "PGBK"
abbrev STAKE_MAGIC : UInt32 := 0x54534750 -- "PGST"
abbrev DEPTH_MAGIC : UInt32 := 0x50444750 -- "PGDP"

/-- What a pool and a claim are counted in. -/
def COIN_KIND  : UInt8 := 1
def MONEY_KIND : UInt8 := 2

/-- Prices carry six decimals, as in `PercGov/Pool.lean`. -/
def POOL_SCALE : UInt64 := 1000000

namespace PErr
  def badVault  : UInt64 := 820
  def slippage  : UInt64 := 821
  def emptyPool : UInt64 := 822
  def notLp     : UInt64 := 823
  def tooThin   : UInt64 := 824
  def closed    : UInt64 := 825
  def badRef    : UInt64 := 826
end PErr

open LeanSVM LeanSVM.Verify

/-- One proposal's two vaults and two pools (`416` bytes). `coinTotal` and `moneyTotal` are what the vaults owe: while
the proposal is open, each side's claims of a kind (the pool's and every stake's) add up to that total. `passMark`
and `failMark` are the prices the pools had before slot `seen` began; governance reads only those. `opened` is the price both pools were
opened at, `endSlot` the slot from which nobody trades, `marginBps` the margin this proposal is decided with (the
realm's, plus the extra of a thin pool), all three fixed at opening. `refMarket` is the realm's reference market (all zero: none) and `refOpen` its mark at
opening; `benchLast` is the opening price as the reference has moved it since (`PercGov.rebase`, never above
`opened`), and `benchAcc` the sum of those over the slots read, the way the decision record sums the two prices.
`feeBps` is the fee of a buy and `minBurn` the fees a pass has to have cost, both the realm's, fixed at opening;
`passBurned` and `failBurned` are the fees taken on each side so far (`PercGov.fee`). A fee is a claim nobody holds:
it stays in the money vault, no stake and no pool has it, and no instruction of this program pays it. -/
svm_struct Book where
  magic      : u32    @ 0
  outcome    : u8     @ 4
  bump       : u8     @ 5
  coinDec    : u8     @ 6
  moneyDec   : u8     @ 7
  proposal   : pubkey @ 8
  coinMint   : pubkey @ 40
  moneyMint  : pubkey @ 72
  coinVault  : pubkey @ 104
  moneyVault : pubkey @ 136
  lp         : pubkey @ 168
  authority  : pubkey @ 200
  coinTotal  : u64    @ 232
  moneyTotal : u64    @ 240
  passCoin   : u64    @ 248
  passMoney  : u64    @ 256
  failCoin   : u64    @ 264
  failMoney  : u64    @ 272
  passMark   : u64    @ 280
  failMark   : u64    @ 288
  seen       : u64    @ 296
  opened     : u64    @ 304
  endSlot    : u64    @ 312
  marginBps  : u64    @ 320
  refOpen    : u64    @ 328
  benchLast  : u64    @ 336
  benchAcc   : u64    @ 344
  refMarket  : pubkey @ 352
  passBurned : u64    @ 384
  failBurned : u64    @ 392
  feeBps     : u64    @ 400
  minBurn    : u64    @ 408

/-- What one owner holds in one book (`104` bytes): claims of each kind on each side. -/
svm_struct Stake where
  magic     : u32    @ 0
  book      : pubkey @ 8
  owner     : pubkey @ 40
  passCoin  : u64    @ 72
  failCoin  : u64    @ 80
  passMoney : u64    @ 88
  failMoney : u64    @ 96

/-- How deep the pools of a realm have to be (`144` bytes). Written once (op 30) and never changed. A realm of this
program names its depth record where the other programs name a market program (`Realm.marketProgram`), so a realm has
exactly one. `minMoney` is the least money a pool may be opened with, `deepMoney` the money under which a pool counts
as thin, `thinBps` the extra margin of a thin pool. All in the smallest unit of `moneyMint`. `refMarket` is the one Lean Percolator market
(of program `refProgram`) whose mark the opening price follows down in a falling market; all zero means none.
`feeBps` is the fee every buy pays, in hundredths of a percent, and `minBurn` the fees that have to have been taken on
the pass side for a proposal to pass. -/
svm_struct Depth where
  magic     : u32    @ 0
  moneyMint : pubkey @ 8
  minMoney  : u64    @ 40
  deepMoney : u64    @ 48
  thinBps   : u64    @ 56
  refProgram : pubkey @ 64
  refMarket  : pubkey @ 96
  feeBps     : u64    @ 128
  minBurn    : u64    @ 136

example : Book.size = 416 := by decide
example : Depth.size = 144 := by decide
example : Stake.size = 104 := by decide

end PercChain
