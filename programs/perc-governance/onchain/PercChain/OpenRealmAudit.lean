import LeanSVM.Verify.PromiseSyntax
import PercChain.ProposeAudit

/-!
# Op 0: open a realm. What is promised

This is the page to read. The proofs are in `OpenRealmProofs.lean`.

A realm holds the rule that decides its proposals: the margin by which "pass" must beat "fail" (in hundredths of a
percent), the least time that the markets must have been read, the largest step of a reading, and the length of a
decision period. It also names the program whose accounts count as markets. Data: the op and those four numbers
(8 bytes each). The second account is the market program.
-/
set_option autoImplicit false

namespace PercChain.Audit
open LeanSVM LeanSVM.Verify PercChain

svm_call OpenRealm accounts PercChain.OpenRealm entry dispatch opcode 0
  records realm : Realm

/-- What the instruction asks for. Anyone can open a realm, for the rent of its account. -/
structure OpenRealm.Allowed (d : OpenRealm) : Prop where
  accounts : d.metas.length = 2 ∧ d.Distinct
  data : 33 ≤ d.ix.size
  /-- A margin of at most 100%, a step of at most 2^24, a period of 1 to 2^24 slots, and a least time that fits in
  the period. -/
  rule : byteArrayReadU64 d.ix 1 ≤ 10000 ∧ byteArrayReadU64 d.ix 17 ≤ PercGov.CAP64 ∧
    byteArrayReadU64 d.ix 25 > 0 ∧ byteArrayReadU64 d.ix 25 ≤ PercGov.CAP64 ∧
    byteArrayReadU64 d.ix 9 ≤ byteArrayReadU64 d.ix 25
  /-- An unused account of this program that signs. -/
  realm : d.realm.signed ∧ d.realm.writable ∧ IsRecord d.realm.old d.pid Realm.size 0

/-- 1. A realm can be opened exactly when this holds. -/
def OpenRealm.WhoCan : Prop := ∀ d : OpenRealm, d.ok ↔ d.Allowed

/-- 2. The new realm holds exactly what the instruction says, and its first proposal gets the number 0. Nothing else
changes, and no other program is called. This program does not check that the market program is a program. -/
def OpenRealm.Effect : Prop := ∀ d : OpenRealm, d.ok →
  d.realm.after =
    { magic := REALM_MAGIC, marginBps := byteArrayReadU64 d.ix 1, minSlots := byteArrayReadU64 d.ix 9
      step := byteArrayReadU64 d.ix 17, periodSlots := byteArrayReadU64 d.ix 25, nextProposalId := 0
      marketProgram := d.marketProgram.key } ∧
  d.realm.OnlyDataChanges ∧ d.OnlyChanges [d.realm.key] ∧ d.calls = []

/-- 3. The rule of a new realm is one that the rules allow (`PercGov.Rule64.Ok`), and its period is short enough for
the 64-bit program. -/
def OpenRealm.InRange : Prop := ∀ d : OpenRealm, d.ok →
  (ruleOf d.realm.after).Ok ∧ d.realm.after.periodSlots.toNat ≤ PercGov.CAP

def OpenRealmPromises : Prop := OpenRealm.WhoCan ∧ OpenRealm.Effect ∧ OpenRealm.InRange

end PercChain.Audit
