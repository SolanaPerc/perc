import PercGov.Decide

/-!
# A proposal

The fields that the other programs of Percolator read are the ones of the test governance (`GovProposal`): `passed`,
`actionKind`, `targetKey`, `newValue`, `proposalId` and `votingEndSlot`. `passed` is 0 for an open proposal and 1 for
one that passed. This module adds 3 for one that failed. (2 stays "passed and vetoed afterwards".)
-/
set_option autoImplicit false

namespace PercGov

def OPEN : Nat := 0
def PASSED : Nat := 1
def FAILED : Nat := 3

structure Proposal where
  passed : Nat
  proposalId : Nat
  actionKind : Nat
  targetKey : Nat
  newValue : Nat
  votingEndSlot : Nat
  pass : Twap
  fail : Twap
deriving DecidableEq, Repr

/-- A new proposal. Both markets start at the same price, in the same slot. -/
def Proposal.open (id kind target value now period price : Nat) : Proposal :=
  { passed := OPEN, proposalId := id, actionKind := kind, targetKey := target, newValue := value,
    votingEndSlot := now + period, pass := Twap.start price now, fail := Twap.start price now }

/-- The slot that an observation is counted at: never later than the end of the decision period. -/
def capSlot (p : Proposal) (now : Nat) : Nat := if now ≤ p.votingEndSlot then now else p.votingEndSlot

/-- Anyone can report the two prices. Only an open proposal takes them. -/
def Proposal.observe (p : Proposal) (r : Rule) (now passPrice failPrice : Nat) : Proposal :=
  if p.passed = OPEN then
    { p with pass := p.pass.observe (capSlot p now) passPrice r.step,
             fail := p.fail.observe (capSlot p now) failPrice r.step }
  else p

/-- Anyone can write the decision down, once, when the decision period is over. The time up to the end is counted
first, at the last counted prices. `none`: the call is refused. -/
def Proposal.finalize (p : Proposal) (r : Rule) (now : Nat) : Option Proposal :=
  if p.passed = OPEN ∧ p.votingEndSlot ≤ now then
    let q := p.observe r p.votingEndSlot p.pass.last p.fail.last
    some { q with passed := if passes r q.pass q.fail then PASSED else FAILED }
  else none

end PercGov
