import LeanSVM.Verify.PromiseSyntax
import PercChain.Program

/-!
# Op 3: open a proposal. What is promised

This is the page to read. The proofs are in `ProposeProofs.lean`.

A proposal says what should change. Two markets price the outcome if it passes and if it fails, and their readings
are kept in a second record, the decision record. Data: the op, the kind of action, the kind of target, the new value
(8 bytes), the target (32 bytes), the receipt program (32 bytes), the price at which both markets start (8 bytes).
The accounts name the two markets. They are written into the decision record, and no instruction changes them, so a
proposal has exactly one market for each side.
-/
set_option autoImplicit false

namespace PercChain.Audit
open LeanSVM LeanSVM.Verify PercChain

svm_call Propose accounts PercChain.Propose entry dispatch opcode 3
  records realm : Realm, proposal : Proposal, decision : Decision, passMarket : Market, failMarket : Market

/-- An account that counts as the market of one side of a proposal: it belongs to the market program of the realm,
and it says that it is a market, of this side, of this proposal. This program cannot check more. That its price is a
real market price is up to the market program. -/
def IsMarket (a : ChainAcct) (program : Pubkey) (side : UInt8) (proposal : Pubkey) : Prop :=
  48 ≤ a.data.size ∧ a.owner = program ∧ (Market.readBytes a.data).magic = MARKET_MAGIC ∧
    (Market.readBytes a.data).side = side ∧ (Market.readBytes a.data).proposal = proposal

/-- What the instruction asks for. No key of the realm and no coins are needed: anyone can open a proposal at any
time, for the rent of its two accounts. So a list of proposals can be filled with junk. That does not change any
reading or what passes. -/
structure Propose.Allowed (d : Propose) : Prop where
  accounts : d.metas.length = 5 ∧ d.Distinct
  /-- A known kind of action, and a starting price of at most 2^24. -/
  data : 83 ≤ d.ix.size ∧ byteArrayRead d.ix 1 ≤ MAX_KIND ∧ byteArrayReadU64 d.ix 75 ≤ PercGov.CAP64
  realm : d.realm.writable ∧ IsRecord d.realm.old d.pid Realm.size REALM_MAGIC
  /-- The rule of the realm is in the range where no sum or product wraps. -/
  rule : d.realm.before.marginBps ≤ 10000 ∧ d.realm.before.step ≤ PercGov.CAP64 ∧
    d.realm.before.periodSlots ≤ PercGov.CAP64
  /-- Two unused accounts of this program that sign, so nobody can write over the records of somebody else. -/
  proposal : d.proposal.signed ∧ d.proposal.writable ∧ IsRecord d.proposal.old d.pid Proposal.size 0
  decision : d.decision.signed ∧ d.decision.writable ∧ IsRecord d.decision.old d.pid Decision.size 0
  /-- The two markets of this proposal, one for each side. -/
  passMarket : IsMarket d.passMarket.old d.realm.before.marketProgram PASS_SIDE d.proposal.key
  failMarket : IsMarket d.failMarket.old d.realm.before.marketProgram FAIL_SIDE d.proposal.key
  /-- The end of the period does not wrap past the largest slot, and the numbers of proposals do not start again. -/
  fits : d.c.slot.toNat + d.realm.before.periodSlots.toNat < 2 ^ 64 ∧
    d.realm.before.nextProposalId.toNat + 1 < 2 ^ 64

/-- 1. A proposal can be opened exactly when this holds. -/
def Propose.WhoCan : Prop := ∀ d : Propose, d.ok ↔ d.Allowed

/-- 2. The new proposal holds exactly what the instruction says and is open. Its period is the realm's, counted from
now. Its number is the next one of the realm, so no two proposals of a realm have the same number. The decision
record names this proposal and its two markets, has read no time yet, and both markets start at the given price. Nothing else changes, in
particular no other proposal and nothing else in the realm, and no other program is called. -/
def Propose.Effect : Prop := ∀ d : Propose, d.ok →
  d.proposal.after =
    { magic := PROP_MAGIC, passed := 0, realm := d.realm.key, proposalId := d.realm.before.nextProposalId
      actionKind := byteArrayRead d.ix 1, targetKind := byteArrayRead d.ix 2, newValue := byteArrayReadU64 d.ix 3
      targetKey := byteArrayReadPubkey d.ix 11, receiptProgram := byteArrayReadPubkey d.ix 43
      votingEndSlot := d.c.slot + d.realm.before.periodSlots, snapshotSupply := 0, yesVotes := 0 } ∧
  d.decision.after =
    { magic := DECISION_MAGIC, proposal := d.proposal.key, seen := d.c.slot, slots := 0
      passLast := byteArrayReadU64 d.ix 75, passAcc := 0, failLast := byteArrayReadU64 d.ix 75, failAcc := 0
      passMarket := d.passMarket.key, failMarket := d.failMarket.key } ∧
  d.realm.after = { d.realm.before with nextProposalId := d.realm.before.nextProposalId + 1 } ∧
  d.proposal.OnlyDataChanges ∧ d.decision.OnlyDataChanges ∧ d.realm.OnlyDataChanges ∧
  d.OnlyChanges [d.realm.key, d.proposal.key, d.decision.key] ∧ d.calls = []

/-- What the decision (op 5) reads of a proposal and its decision record. -/
def stateOf (p : Proposal) (q : Decision) : PercGov.M64 :=
  { passed := p.passed, endSlot := p.votingEndSlot, seen := q.seen, slots := q.slots, passLast := q.passLast
    passAcc := q.passAcc, failLast := q.failLast, failAcc := q.failAcc }

/-- The rule that the decision reads of a realm. -/
def ruleOf (r : Realm) : PercGov.Rule64 := { marginBps := r.marginBps, minSlots := r.minSlots, step := r.step }

/-- 3. The link to the rules. The new records stand for the proposal that the rules call `Proposal.open`, in the
range where the 64-bit program and the rules agree (`PercGov.Rep`), and the rule of the realm is one that the rules
allow. So the theorems of `PercGov/Machine.lean` apply to every proposal that this instruction opens. The rules do not
look at the target, so it is any number here. -/
def Propose.Stands : Prop := ∀ d : Propose, d.ok →
  (ruleOf d.realm.after).Ok ∧
  ∀ target : Nat, PercGov.Rep (stateOf d.proposal.after d.decision.after)
    (PercGov.Proposal.open d.realm.before.nextProposalId.toNat (byteArrayRead d.ix 1).toNat target
      (byteArrayReadU64 d.ix 3).toNat d.c.slot.toNat d.realm.before.periodSlots.toNat
      (byteArrayReadU64 d.ix 75).toNat)

def ProposePromises : Prop := Propose.WhoCan ∧ Propose.Effect ∧ Propose.Stands

end PercChain.Audit
