import PercChain.Layout
import PercGov.ConnectedMachine

/-!
# Lean Percolator Core market view, at the layout that is actually deployed

Pinned source: aeyakovenko/percolator-lean a0f07682dd3add187260e7fa8e16fa7c1adcffb2 — the revision PERC built and
deployed to mainnet. The offsets below are the ones the vendored engine client uses
(`programs/pumpfolio-perps/client/lean/constants.ts`, `MktOff` and `MARKET_SIZE`), and that client parses the real
market accounts on mainnet: `scripts/perc-stale-price/monitor.ts` reads every market account of the core program at
464 bytes and decodes it with these same offsets.

This replaces the earlier 456-byte view, which was pinned to a later upstream revision and does not match the bytes
PERC runs. `src/test/perc-governance-layout.test.ts` fails if the offsets here and the offsets in the vendored client
ever disagree.

`Core.lean` reads this record in the compiled program `PercChain.Core.dispatch` (`CoreProgram.lean`). The older
program `PercChain.dispatch` (`Program.lean`) still reads the PGMK stand-in and is kept for its own tests only.
-/
namespace PercChain
open LeanSVM LeanSVM.Verify

/-- A market of the deployed Core (`464` bytes, magic "MKTP"). Only the fields governance reads are named; the
record still has to be the whole account, so the tail fields fix its size. -/
svm_struct PercolatorMarket where
  magic          : u32    @ 0
  status         : u8     @ 4
  marketId       : u64    @ 8
  dex            : pubkey @ 16
  oracleAuth     : pubkey @ 48
  markPrice      : u64    @ 80
  lastOracleSlot : u64    @ 88
  maxStaleness   : u64    @ 112
  imBps          : u64    @ 128
  mmBps          : u64    @ 136
  liqFeeBps      : u64    @ 144
  tradeFeeBps    : u64    @ 152
  maxMoveBps     : u64    @ 160
  oiLong         : u64    @ 208
  oiShort        : u64    @ 216
  buffer         : u64    @ 400
  bufferAuth     : pubkey @ 408
  cumFronted     : u64    @ 440
  cumRepaid      : u64    @ 448
  cumBadDebtPaid : u64    @ 456

/-- Keep prices in E6 exactly as Core stores them; never silently cap or divide one side differently. -/
def PercolatorMarket.header (m : PercolatorMarket)
    (key owner dex oracle size : Nat) : PercGov.PercolatorPrice.Header :=
  { key, owner, dex, oracle, size, magic := m.magic.toNat, status := m.status.toNat,
    mark := m.markPrice.toNat, oracleSlot := m.lastOracleSlot.toNat,
    maxStaleness := m.maxStaleness.toNat }

/-- Numeric admission only. Keys here must come from checked account equality, not caller data. -/
def PercolatorMarket.readCandidate (m : PercolatorMarket)
    (binding : PercGov.PercolatorPrice.Binding) (key owner dex oracle size now : Nat) : Option Nat :=
  PercGov.PercolatorPrice.read binding (m.header key owner dex oracle size) now

example : PercolatorMarket.size = 464 := by decide
example : PercolatorMarket.markPriceOff = 80 := by decide
example : PercolatorMarket.lastOracleSlotOff = 88 := by decide
example : PercolatorMarket.maxStalenessOff = 112 := by decide
example : PercolatorMarket.dexOff = 16 := by decide
example : PercolatorMarket.oracleAuthOff = 48 := by decide
example : PercolatorMarket.maxMoveBpsOff = 160 := by decide
example : PercolatorMarket.oiLongOff = 208 := by decide
example : PercolatorMarket.oiShortOff = 216 := by decide

abbrev PAIR_MAGIC : UInt32 := 0x52504750 -- "PGPR"
/-- The magic of a market account of the deployed Core, the same value the vendored client checks. -/
abbrev CORE_MARKET_MAGIC : UInt32 := 0x50544B4D -- "MKTP"

/-- The record of one conditional pair (`256` bytes), an account of this program. It is written once, in the same
instruction that opens its proposal, so a proposal has exactly one pair. It names the two Lean Percolator markets of
the proposal, their program, their exchange and their price key; it counts the money in its vault; and it keeps one
mark for each side, which only fills on that side move (`PercGov.mark64`). `base` is what the account held before
any money came in: the vault is the lamports above it. -/
svm_struct Pair where
  magic       : u32    @ 0
  outcome     : u8     @ 4
  proposal    : pubkey @ 8
  coreProgram : pubkey @ 40
  dex         : pubkey @ 72
  priceKey    : pubkey @ 104
  passMarket  : pubkey @ 136
  failMarket  : pubkey @ 168
  maxAge      : u64    @ 200
  vault       : u64    @ 208
  passMark    : u64    @ 216
  failMark    : u64    @ 224
  minSize     : u64    @ 232
  base        : u64    @ 240
  step        : u64    @ 248

abbrev POSITION_MAGIC : UInt32 := 0x53504750 -- "PGPS"

/-- What one owner holds in one pair (`88` bytes): a claim on the pass side and a claim on the fail side. -/
svm_struct Position where
  magic : u32    @ 0
  pair  : pubkey @ 8
  owner : pubkey @ 40
  pass  : u64    @ 72
  fail  : u64    @ 80

/-- The words of a market that the joined reading of `PercGov/ConnectedMachine.lean` takes. -/
def PercolatorMarket.words (m : PercolatorMarket) : PercGov.Mark64 :=
  { magic := m.magic, status := m.status, mark := m.markPrice, slot := m.lastOracleSlot, maxStaleness := m.maxStaleness }

example : Pair.size = 256 := by decide
example : Position.size = 88 := by decide
example : CORE_MARKET_MAGIC.toNat = 0x50544B4D := by decide

end PercChain
