import LeanSVM.Verify.TypedStruct
import LeanSVM.Verify.TypedRecordForm
import LeanSVM.Verify.TypedMath

/-!
# Records of the decision-market governance program

`Proposal` is byte for byte the `GovProposal` of the test governance module of percolator-lean (144 bytes, first word
"GVRP"), because the other programs read a decision there. `snapshotSupply` and `yesVotes` are not used and stay 0.
The readings of the two markets are in a second record, `Decision`.
-/
namespace PercChain

open LeanSVM
open LeanSVM.Verify

abbrev PROP_MAGIC     : UInt32 := 0x50525647 -- "GVRP", as in the test module
abbrev REALM_MAGIC    : UInt32 := 0x4C524750 -- "PGRL"
abbrev DECISION_MAGIC : UInt32 := 0x43444750 -- "PGDC"
abbrev MARKET_MAGIC   : UInt32 := 0x4B4D4750 -- "PGMK"

/-- The two sides of a decision: the market that prices "if it passes", and the one for "if it fails". -/
def PASS_SIDE : UInt8 := 1
def FAIL_SIDE : UInt8 := 2

namespace PErr
  def aliased       : UInt64 := 800
  def badMagic      : UInt64 := 801
  def realmMismatch : UInt64 := 802
  def notOpen       : UInt64 := 803
  def tooEarly      : UInt64 := 804
  def badOp         : UInt64 := 805
  def wrongDecision : UInt64 := 806
  def badParams     : UInt64 := 807
  def badRule       : UInt64 := 808
  def wrongMarket   : UInt64 := 809
end PErr

/-- The rule of a realm (`80` bytes). Frozen when the realm is opened, except `nextProposalId`. `marketProgram` is the
program whose accounts count as markets. -/
svm_struct Realm where
  magic          : u32 @ 0
  marginBps      : u64 @ 8
  minSlots       : u64 @ 16
  step           : u64 @ 24
  periodSlots    : u64 @ 32
  nextProposalId : u64 @ 40
  marketProgram  : pubkey @ 48

/-- A proposal (`144` bytes), the layout of `GovProposal`. `passed`: 0 open, 1 passed, 3 failed. -/
svm_struct Proposal where
  magic          : u32    @ 0
  passed         : u8     @ 4
  actionKind     : u8     @ 5
  targetKind     : u8     @ 6
  realm          : pubkey @ 8
  proposalId     : u64    @ 40
  targetKey      : pubkey @ 48
  receiptProgram : pubkey @ 80
  newValue       : u64    @ 112
  votingEndSlot  : u64    @ 120
  snapshotSupply : u64    @ 128
  yesVotes       : u64    @ 136

/-- The readings of the two markets of one proposal (`152` bytes), and which two accounts are its markets. The two
are named when the proposal is opened and never change, so a proposal has one market for each side. -/
svm_struct Decision where
  magic    : u32    @ 0
  proposal : pubkey @ 8
  seen     : u64    @ 40
  slots    : u64    @ 48
  passLast : u64    @ 56
  passAcc  : u64    @ 64
  failLast : u64    @ 72
  failAcc  : u64    @ 80
  passMarket : pubkey @ 88
  failMarket : pubkey @ 120

/-- What this program reads of a market (`48` bytes at least). The market belongs to another program, the realm's
`marketProgram`, which is not written yet. That program has to see to it that a proposal has one market for each
side, and that `price` is the market's price. This program only checks who owns the account and what it says. -/
svm_struct Market where
  magic    : u32    @ 0
  side     : u8     @ 4
  proposal : pubkey @ 8
  price    : u64    @ 40

end PercChain
