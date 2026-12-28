import PercChain.Layout
import PercGov.ConnectedMachine

/-!
# Lean Percolator Core market view

Pinned source: aeyakovenko/percolator-lean f13fe87c8ec181dae717e2c262d80cbbc3b2a324,
Percolator/Records.lean. This is NOT the old PGMK stand-in format.
The 456-byte view uses the actual Core offsets. The dispatch still uses PGMK until
binding creation, authenticated byte-level admission, and conditional price economics are joined.
-/
namespace PercChain
open LeanSVM LeanSVM.Verify

svm_struct PercolatorMarket where
  magic : u32 @ 0
  status : u8 @ 4
  dex : pubkey @ 16
  oracleAuth : pubkey @ 48
  maxStaleness : u64 @ 264
  markPrice : u64 @ 280
  lastOracleSlot : u64 @ 288
  fundingOwed : u64 @ 448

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

example : PercolatorMarket.size = 456 := by decide
example : PercolatorMarket.markPriceOff = 280 := by decide
example : PercolatorMarket.lastOracleSlotOff = 288 := by decide
example : PercolatorMarket.maxStalenessOff = 264 := by decide
example : PercolatorMarket.dexOff = 16 := by decide
example : PercolatorMarket.oracleAuthOff = 48 := by decide

abbrev PAIR_MAGIC : UInt32 := 0x52504750 -- "PGPR"
abbrev CORE_MARKET_MAGIC : UInt32 := 0x50544B4D -- "MKTP"

/-- The record of one conditional pair (`216` bytes). It belongs to the pair program, the realm's `marketProgram`,
which holds the vault and is the price key of both markets. It says which two Lean Percolator markets are the two
sides of which proposal. -/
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

/-- The words of a market that the joined reading of `PercGov/ConnectedMachine.lean` takes. -/
def PercolatorMarket.words (m : PercolatorMarket) : PercGov.Mark64 :=
  { magic := m.magic, status := m.status, mark := m.markPrice, slot := m.lastOracleSlot, maxStaleness := m.maxStaleness }

example : Pair.size = 216 := by decide
example : CORE_MARKET_MAGIC.toNat = 0x50544B4D := by decide

end PercChain
