import LeanSVM.Verify.PromiseSyntax
import PercChain.ProposeAudit

/-!
# Ops 4 and 5: read the two markets, and decide. What is promised

This is the page to read. The proofs are in `DecideProofs.lean`.

Op 4 reads the prices of the two markets of an open proposal into its decision record. Op 5 writes the decision down
when the period is over. Anyone can send both, nobody has to sign, and the data of both is only the op.
-/
set_option autoImplicit false

namespace PercChain.Audit
open LeanSVM LeanSVM.Verify PercChain

svm_call Observe accounts PercChain.Observe entry dispatch opcode 4
  records proposal : Proposal, decision : Decision, realm : Realm, passMarket : Market, failMarket : Market
svm_call Finalize accounts PercChain.Finalize entry dispatch opcode 5
  records proposal : Proposal, decision : Decision, realm : Realm

/-- A decision record with the readings of `o`. -/
def withReadings (q : Decision) (o : PercGov.M64) : Decision :=
  { q with seen := o.seen, slots := o.slots, passLast := o.passLast, passAcc := o.passAcc, failLast := o.failLast
           failAcc := o.failAcc }

/-- The three records stand for the proposal `p` of the rules: the rule of the realm is one that the rules allow,
and the words of the proposal and its decision record are `p`, in the range where nothing wraps (`PercGov.Rep`). -/
def StandsFor (realm : Realm) (proposal : Proposal) (decision : Decision) (p : PercGov.Proposal) : Prop :=
  (ruleOf realm).Ok ∧ PercGov.Rep (stateOf proposal decision) p

/-! ### Op 4: read the two markets -/

structure Observe.Allowed (d : Observe) : Prop where
  accounts : d.metas.length = 5 ∧ d.Distinct
  /-- An open proposal of this realm. -/
  proposal : IsRecord d.proposal.old d.pid Proposal.size PROP_MAGIC ∧ d.proposal.before.realm = d.realm.key ∧
    d.proposal.before.passed = 0
  /-- The decision record of this proposal. -/
  decision : d.decision.writable ∧ IsRecord d.decision.old d.pid Decision.size DECISION_MAGIC ∧
    d.decision.before.proposal = d.proposal.key
  realm : IsRecord d.realm.old d.pid Realm.size REALM_MAGIC
  /-- The two markets that the decision record names since the proposal was opened. Nobody can bring others. -/
  bound : d.decision.before.passMarket = d.passMarket.key ∧ d.decision.before.failMarket = d.failMarket.key
  passMarket : IsMarket d.passMarket.old d.realm.before.marketProgram PASS_SIDE d.proposal.key
  failMarket : IsMarket d.failMarket.old d.realm.before.marketProgram FAIL_SIDE d.proposal.key

/-- 1. The markets can be read exactly when this holds. No price is refused: a price over 2^24 counts as 2^24. -/
def Observe.WhoCan : Prop := ∀ d : Observe, d.ok ↔ d.Allowed

/-- The readings after op 4: the step `observe` of the 64-bit rules, with the slot of the chain and the two prices
that the markets show. -/
def Observe.next (d : Observe) : PercGov.M64 :=
  (stateOf d.proposal.before d.decision.before).observe (ruleOf d.realm.before) d.c.slot d.passMarket.before.price
    d.failMarket.before.price

/-- 2. The decision record gets those readings. Nothing else changes, also not the proposal, the realm or the
markets, and no other program is called. -/
def Observe.Effect : Prop := ∀ d : Observe, d.ok →
  d.decision.after = withReadings d.decision.before d.next ∧
  d.decision.OnlyDataChanges ∧ d.OnlyChanges [d.decision.key] ∧ d.calls = []

/-- 3. The link to the rules. If the records stood for the proposal `p` before, they stand afterwards for `p` after
the rules' step `Proposal.observe`, with the same slot and the same two prices, capped at 2^24. -/
def Observe.Keeps : Prop := ∀ (d : Observe) (p : PercGov.Proposal), d.ok →
  StandsFor d.realm.before d.proposal.before d.decision.before p →
  d.proposal.after = d.proposal.before ∧ d.realm.after = d.realm.before ∧
  StandsFor d.realm.after d.proposal.after d.decision.after
    (p.observe (ruleOf d.realm.before).spec d.c.slot.toNat (min d.passMarket.before.price.toNat PercGov.CAP)
      (min d.failMarket.before.price.toNat PercGov.CAP))

/-! ### Op 5: decide -/

structure Finalize.Allowed (d : Finalize) : Prop where
  accounts : d.metas.length = 3 ∧ d.Distinct
  /-- An open proposal of this realm. -/
  proposal : d.proposal.writable ∧ IsRecord d.proposal.old d.pid Proposal.size PROP_MAGIC ∧
    d.proposal.before.realm = d.realm.key ∧ d.proposal.before.passed = 0
  /-- The decision record of this proposal. -/
  decision : d.decision.writable ∧ IsRecord d.decision.old d.pid Decision.size DECISION_MAGIC ∧
    d.decision.before.proposal = d.proposal.key
  realm : IsRecord d.realm.old d.pid Realm.size REALM_MAGIC
  /-- The period is over. -/
  over : d.proposal.before.votingEndSlot ≤ d.c.slot

/-- 4. A proposal can be decided exactly when this holds. A decided proposal is not open, so it cannot be decided
again, and its markets cannot be read again. -/
def Finalize.WhoCan : Prop := ∀ d : Finalize, d.ok ↔ d.Allowed

/-- The decision of op 5: `decided` of the 64-bit rules. -/
def Finalize.next (d : Finalize) : PercGov.M64 :=
  (stateOf d.proposal.before d.decision.before).decided (ruleOf d.realm.before)

/-- 5. The proposal is marked as passed (1) or failed (3), and the decision record gets the final readings. Nothing
else changes, also not in the proposal, and no other program is called. -/
def Finalize.Effect : Prop := ∀ d : Finalize, d.ok →
  d.proposal.after = { d.proposal.before with passed := d.next.passed } ∧
  d.decision.after = withReadings d.decision.before d.next ∧
  (d.next.passed = 1 ∨ d.next.passed = 3) ∧
  d.proposal.OnlyDataChanges ∧ d.decision.OnlyDataChanges ∧
  d.OnlyChanges [d.proposal.key, d.decision.key] ∧ d.calls = []

/-- 6. The link to the rules. If the records stood for the proposal `p` before, the rules decide `p` at this slot,
and the records stand afterwards for the decided proposal. So "passed" is written exactly when the rules say so. -/
def Finalize.Decides : Prop := ∀ (d : Finalize) (p : PercGov.Proposal), d.ok →
  StandsFor d.realm.before d.proposal.before d.decision.before p →
  ∃ p', p.finalize (ruleOf d.realm.before).spec d.c.slot.toNat = some p' ∧ d.realm.after = d.realm.before ∧
    StandsFor d.realm.after d.proposal.after d.decision.after p'

/-! ### From opening to the decision

`Propose.Stands` says that a new proposal stands for `Proposal.open` of the rules. `Observe.Keeps` and
`Finalize.Decides` say that each later step is the rules' step. `PercGov.life_rep` (in `PercGov/Machine.lean`) puts
the steps of the 64-bit rules together: open, any number of readings, the decision. -/

def DecidePromises : Prop :=
  Observe.WhoCan ∧ Observe.Effect ∧ Observe.Keeps ∧ Finalize.WhoCan ∧ Finalize.Effect ∧ Finalize.Decides

end PercChain.Audit
