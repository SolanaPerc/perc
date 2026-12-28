import LeanSVM.Svm.AccountsMacro
import LeanSVM.Verify.DslPubkeyQuery
import LeanSVM.Verify.HandlerForm
import PercChain.Layout
import PercGov.Machine

/-!
# Open a realm (Op 0)

A realm says by which rule its proposals are decided, and which program's accounts count as markets. Anyone can open
one, in an unused account of this program that signs. The rule is frozen: no instruction changes it afterwards.

The handler refuses a rule outside the range of `PercGov/Machine.lean`: a margin over 100%, a step or a period over
2^24 slots, a period of 0, or a minimum time longer than the period (then nothing could ever pass).
-/
set_option autoImplicit false

namespace PercChain
open LeanSVM LeanSVM.Verify LeanSVM.Verify.Query LeanSVM.Verify.VerifiedHandler
open LeanSVM.Verify.DslPubkeyQuery

accounts OpenRealm := realm, marketProgram

structure Terms where
  margin  : UInt64
  minimum : UInt64
  step    : UInt64
  period  : UInt64
  markets : Pubkey

open OpenRealm in
/-- Op 0. Data: `[0, marginBps : u64, minSlots : u64, step : u64, periodSlots : u64]`. -/
@[inline] def openRealmHandler (_now : UInt64) : Handler 1 (Fin count) 33 Terms Unit where
  targets := fun _ => realm
  specs := [(realm, {
      writable := true
      signer := true
      owner := .program
      minSize := Realm.size
      exactSize := some Realm.size
      tag := some (Realm.magicOff, 0)
      errTag := Err.accountAlreadyInitialized }),
    (marketProgram, {})]
  errAlias := PErr.aliased
  read := do
    let margin ← Query.arg 1
    Query.check (margin <= 10000) PErr.badRule
    let minimum ← Query.arg 9
    let step ← Query.arg 17
    Query.check (step <= PercGov.CAP64) PErr.badRule
    let period ← Query.arg 25
    Query.check (period > 0) PErr.badRule
    Query.check (period <= PercGov.CAP64) PErr.badRule
    Query.check (minimum <= period) PErr.badRule
    return ⟨margin, minimum, step, period, ← readKey marketProgram⟩
  compute := fun _ _ => Pure.pure ()
  fields := fun _ v _ _ =>
    Writes.put Realm.magicOff REALM_MAGIC.toUInt64 <|
    Writes.put Realm.marginBpsOff v.margin <|
    Writes.put Realm.minSlotsOff v.minimum <|
    Writes.put Realm.stepOff v.step <|
    Writes.put Realm.periodSlotsOff v.period <|
    Writes.put Realm.nextProposalIdOff 0 <|
    putPubkey Realm.marketProgramOff v.markets Writes.nil
  event := fun v _ _ => ⟨0, v.period, v.margin, v.step, 0⟩

end PercChain
