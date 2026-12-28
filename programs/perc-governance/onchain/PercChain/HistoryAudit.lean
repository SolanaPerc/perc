import LeanSVM.Verify.PromiseHistory
import LeanSVM.Verify.HistoryStays
import PercChain.OpenRealmAudit
import PercChain.DecideAudit

/-!
# Over any history. What is promised

This is the page to read. The proofs are in `HistoryProofs.lean`.

Any sequence of whole transactions, of this and of other programs, and the passing of time. The program starts on a
chain where it owns no account.
-/
set_option autoImplicit false

namespace PercChain.Audit
open LeanSVM LeanSVM.Verify PercChain

/-- The instruction `d` is the entry of a history that led from `c` to `c'`. -/
def Ran {op : UInt8} {n : Nat} (d : Attempt dispatch op n) (dep : Deployment) (c : Chain) (entry : TxEntry)
    (c' : Chain) : Prop :=
  d.ok ∧ d.pid = dep.progId ∧ d.c = c ∧ d.committed = c' ∧ entry = .ours d.metas d.sg d.ix d.calls

/-- 1. Every call of the program that succeeds is one of these four. So the sentences about them (`Effect`) say
everything that the program can do. Everything else is refused: no data, another first byte, another number of
accounts. -/
def EveryCallIsDescribed : Prop := ∀ (dep : Deployment) (c c' : Chain) (ms : List TxAccMeta) (signers : List Pubkey)
  (data : ByteArray) (calls : List CpiCall), dep.entrypoint = dispatch →
  EntryStep dep c (.ours ms signers data calls) c' →
  (∃ d : OpenRealm, Ran d dep c (.ours ms signers data calls) c') ∨
  (∃ d : Propose, Ran d dep c (.ours ms signers data calls) c') ∨
  (∃ d : Observe, Ran d dep c (.ours ms signers data calls) c') ∨
  (∃ d : Finalize, Ran d dep c (.ours ms signers data calls) c')

/-- The bytes of a realm, of a proposal, of a decision record. -/
def IsRealmData (d : ByteArray) : Prop := d.size = 80 ∧ byteArrayReadU32 d 0 = REALM_MAGIC
def IsProposalData (d : ByteArray) : Prop := d.size = 144 ∧ byteArrayReadU32 d 0 = PROP_MAGIC
def IsDecisionData (d : ByteArray) : Prop := d.size = 152 ∧ byteArrayReadU32 d 0 = DECISION_MAGIC

/-- The same realm, except for the number that its next proposal gets. -/
def SameRule (d d' : ByteArray) : Prop :=
  Realm.readBytes d' = { Realm.readBytes d with nextProposalId := (Realm.readBytes d').nextProposalId }

/-- The same proposal, except for `passed`, and a decision that was written is still the same. -/
def Continues (d d' : ByteArray) : Prop :=
  Proposal.readBytes d' = { Proposal.readBytes d with passed := (Proposal.readBytes d').passed } ∧
  ((Proposal.readBytes d).passed ≠ 0 → (Proposal.readBytes d').passed = (Proposal.readBytes d).passed)

/-- A decision record of the same proposal, with the same two markets. -/
def SameMarkets (d d' : ByteArray) : Prop :=
  (Decision.readBytes d').proposal = (Decision.readBytes d).proposal ∧
  (Decision.readBytes d').passMarket = (Decision.readBytes d).passMarket ∧
  (Decision.readBytes d').failMarket = (Decision.readBytes d).failMarket

/-- 2. A realm is never closed, and its rule and its market program never change, whatever anybody sends. -/
def TheRuleNeverChanges : Prop := ∀ (dep : Deployment) (c c' : Chain) (es : List TxEntry),
  Reached dispatch dep c → HistoryPath (EntryStep dep) c es c' → Stays dep.progId IsRealmData SameRule c c'

/-- 3. A proposal is never closed, and nothing of it changes except `passed`. Once a decision is written it stays:
no call of this or of another program changes it. -/
def ADecisionIsFinal : Prop := ∀ (dep : Deployment) (c c' : Chain) (es : List TxEntry),
  Reached dispatch dep c → HistoryPath (EntryStep dep) c es c' → Stays dep.progId IsProposalData Continues c c'

/-- 4. A decision record is never closed, and it keeps its proposal and its two markets. So a proposal has the same
one market for each side from its opening to its decision. -/
def TheMarketsNeverChange : Prop := ∀ (dep : Deployment) (c c' : Chain) (es : List TxEntry),
  Reached dispatch dep c → HistoryPath (EntryStep dep) c es c' → Stays dep.progId IsDecisionData SameMarkets c c'

def HistoryPromises : Prop :=
  EveryCallIsDescribed ∧ TheRuleNeverChanges ∧ ADecisionIsFinal ∧ TheMarketsNeverChange

end PercChain.Audit
