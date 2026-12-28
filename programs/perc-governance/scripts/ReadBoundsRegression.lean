/-
  Regression tests for what the toolkit's read-bounds VC (`certifyReadBounds`, lean-svm#136) does and
  does not accept, at the pinned lean-svm commit. Each limitation is a pair of tiny programs that
  differ in one thing: one is refused, the other passes. They explain why `PercChain.Core.dispatch`
  is NOT CERTIFIED (see `ReadBounds.lean`), and they fail loudly if a toolkit update changes a verdict.

  Nothing here is part of a compiled program. This file is imported by nothing, so the recorded
  bytes in `onchain/programs.json` cannot depend on it.

  A refusal means "not proven", never "out of bounds".

  Run inside the built onchain package:
    lake env lean <this file>
  or with scripts/read-bounds.sh. Any wrong verdict is an error and a non-zero exit.
-/
import LeanSVM.Compiler.CertifyDriver
import LeanSVM.Compiler.DataLenBoundsCertify
import LeanSVM.Input

set_option autoImplicit false

namespace LeanSVM.AccountView
open LeanSVM LeanSVM.Input

/-- `nextCursor`, word for word. The compiler never turns a `LeanSVM.AccountView.*` name other than
    `nextCursor` into a shared subroutine, so this one stays inline however often it is used. -/
@[inline] def stepInline (acc : AccountView) : SolanaM Ptr := do
  let dup ← rawLoadU8 acc
  if dup == ABI.nonDupMarker then
    let dlen ← rawLoadU64 (acc + ABI.accDataLenOffset)
    let stride := (dlen + ABI.accStrideRoundAdd) &&& ABI.align8Mask
    return acc + stride
  else
    return acc + 8

/-- `Input.skipAccounts`, word for word, on `stepInline`. -/
def skipInline (cursor : Ptr) (remaining : UInt64) : SolanaM Ptr := do
  if h : remaining = 0 then
    return cursor
  else
    let next ← stepInline cursor
    skipInline next (remaining - 1)
termination_by remaining.toNat
decreasing_by
  have h1 : (1 : UInt64).toNat = 1 := rfl
  have hpos : 0 < remaining.toNat := by
    have hne : remaining.toNat ≠ 0 := fun hz => h (UInt64.toNat_inj.mp (by rw [hz]; rfl))
    omega
  change (remaining - 1).toNat < remaining.toNat
  rw [UInt64.toNat_sub_of_le, h1]
  · omega
  · exact UInt64.le_iff_toNat_le.mpr (by rw [h1]; omega)

end LeanSVM.AccountView

namespace ReadBoundsRegression

open LeanSVM LeanSVM.Input

/-! ### 1. The account walk -/

/-- Refused: the instruction data is found by walking from the FIRST account with the full count
    (`parseIxOnly`, which `CheckedDispatch.dispatchRows` and every `PercChain.Core` handler use). -/
def walkFromFirst (input : Ptr) : SolanaM Unit := do
  let (_, _, ix, _) ← parseIxOnly input
  SolanaM.require (ix.len >= 1) Err.invalidInstructionData
  let op ← loadU8 ix.ptr 0
  SolanaM.require (op == 7) 1

/-- Passes: the same read, the count checked first and the walk started after one account. -/
def walkAfterOne (input : Ptr) : SolanaM Unit := do
  let (_, ix, _) ← parse1 input
  SolanaM.require (ix.len >= 1) Err.invalidInstructionData
  let op ← loadU8 ix.ptr 0
  SolanaM.require (op == 7) 1

/-- Passes: `nextCursor` used four times (three steps and the tail walk), so it is inlined. -/
def fourSteps (input : Ptr) : SolanaM Unit := do
  let (_, _, a2, _, _) ← parse3 input
  AccountView.requireNonDup a2
  SolanaM.require (← AccountView.isSigner a2) Err.missingRequiredSignature

/-- Passes, although `nextCursor` is used more than four times and so becomes a shared subroutine:
    straight steps from the first account are followed through the call. -/
def sixSteps (input : Ptr) : SolanaM Unit := do
  let n ← numAccounts input
  SolanaM.require (n >= 6) Err.notEnoughAccountKeys
  let a0 := firstAccount input
  let a1 ← AccountView.nextCursor a0
  let a2 ← AccountView.nextCursor a1
  let a3 ← AccountView.nextCursor a2
  let a4 ← AccountView.nextCursor a3
  let a5 ← AccountView.nextCursor a4
  AccountView.requireNonDup a5
  SolanaM.require (← AccountView.isSigner a5) Err.missingRequiredSignature

/-- Refused: six accounts and then the instruction data (`parse6`). The walk over the remaining
    accounts is a loop around the shared `nextCursor`, and the checker does not follow a loop's
    cursor through a call, so the read of the instruction data behind it is not proven. -/
def sixThenData (input : Ptr) : SolanaM Unit := do
  let (_, _, _, _, _, a5, ix, _) ← parse6 input
  SolanaM.require (ix.len >= 1) Err.invalidInstructionData
  AccountView.requireNonDup a5
  SolanaM.require (← AccountView.isSigner a5) Err.missingRequiredSignature

/-- Passes: `sixThenData` with the step and the loop kept inline. -/
def sixThenDataInline (input : Ptr) : SolanaM Unit := do
  let n ← numAccounts input
  SolanaM.require (n >= 6) Err.notEnoughAccountKeys
  let a0 := firstAccount input
  let a1 ← AccountView.stepInline a0
  let a2 ← AccountView.stepInline a1
  let a3 ← AccountView.stepInline a2
  let a4 ← AccountView.stepInline a3
  let a5 ← AccountView.stepInline a4
  let after5 ← AccountView.stepInline a5
  let after ← AccountView.skipInline after5 (n - 6)
  let ixLen ← rawLoadU64 after
  SolanaM.require (ixLen >= 1) Err.invalidInstructionData
  AccountView.requireNonDup a5
  SolanaM.require (← AccountView.isSigner a5) Err.missingRequiredSignature

/-! ### 2. The account size -/

/-- A size check in a shared subroutine, the way `PercChain.Core.checkRec` holds it. -/
@[noinline] def sized (acc : AccountView) (size : UInt64) : SolanaM Unit := do
  AccountView.requireNonDup acc
  SolanaM.require ((← AccountView.dataLen acc) == size) Err.invalidAccountData
  SolanaM.require ((← loadU32 (AccountView.dataPtr acc) 0) == 7) Err.invalidAccountData

/-- Refused: the size is checked only inside the subroutine, and the handler then writes. -/
def sizeInHelper (input : Ptr) : SolanaM Unit := do
  let (a0, a1, _, _) ← parse2 input
  sized a0 16
  sized a1 16
  storeU64 (AccountView.dataPtr a1) 8 1

/-- Passes: the same, with the size check repeated where the write is. It can never fail there. -/
def sizeInHandler (input : Ptr) : SolanaM Unit := do
  let (a0, a1, _, _) ← parse2 input
  sized a0 16
  sized a1 16
  SolanaM.require ((← AccountView.dataLen a1) == 16) Err.invalidAccountData
  storeU64 (AccountView.dataPtr a1) 8 1

/-- Refused: the check in the handler is one byte short of the write. -/
def sizeShort (input : Ptr) : SolanaM Unit := do
  let (a0, a1, _, _) ← parse2 input
  sized a0 16
  sized a1 16
  SolanaM.require ((← AccountView.dataLen a1) >= 15) Err.invalidAccountData
  storeU64 (AccountView.dataPtr a1) 8 1

/-! ### 3. The clock -/

/-- Passes: one account and a header read, no clock. -/
def noClock (input : Ptr) : SolanaM Unit := do
  let (a0, _, _) ← parse1 input
  SolanaM.require ((← AccountView.lamports a0) > 0) 1

/-- Refused: `noClock` with the slot read from the clock (`getClockSlot`), which writes the sysvar
    into a scratch buffer the checker cannot classify (`lean-svm#265`). Ops 0, 3, 4 and 5 do this. -/
def withClock (input : Ptr) : SolanaM Unit := do
  let (a0, _, _) ← parse1 input
  SolanaM.require ((← AccountView.lamports a0) > 0) 1
  let slot ← getClockSlot
  SolanaM.require (slot > 0) 1

end ReadBoundsRegression

open Lean Elab Command
open LeanSVM.Compiler
open LeanSVM.Compiler.DataLenBounds

private def syscallsOf (p : Program) : List String :=
  ((p.entry :: p.helpers.toList).flatMap fun f => f.blocks.toList.flatMap fun b =>
    b.stmts.toList.filterMap fun s => match s with | .syscall _ sym _ => some sym | _ => none).eraseDups

private def helpersOf (p : Program) : List String := p.helpers.toList.map (·.name)

/-- `passes = true`: a certificate is expected. `helper`: a subroutine the compiled program must
    (`some (name, true)`) or must not (`some (name, false)`) contain. `syscall`: likewise. -/
private def expect (src : Name) (passes : Bool) (helper : Option (String × Bool) := none)
    (syscall : Option (String × Bool) := none) : CommandElabM Unit := do
  match diagnoseStrict (← getEnv) src with
  | .error _ => throwError "{src}: does not compile"
  | .ok r =>
    let got := (certifyReadBounds r.optProg).isSome
    if got != passes then
      throwError "{src}: read-bounds {if got then "PASS" else "NOT CERTIFIED"}, expected {if passes then "PASS" else "NOT CERTIFIED"}"
    if let some (h, want) := helper then
      if (helpersOf r.optProg).contains h != want then
        throwError "{src}: subroutine {h} {if want then "missing" else "present"}; subroutines: {helpersOf r.optProg}"
    if let some (s, want) := syscall then
      if (syscallsOf r.optProg).contains s != want then
        throwError "{src}: syscall {s} {if want then "missing" else "present"}; syscalls: {syscallsOf r.optProg}"
    logInfo m!"ok  {src}: {if got then "PASS" else "NOT CERTIFIED"}, as expected"

run_cmd do
  let step := "LeanSVM.AccountView.nextCursor"
  -- 1. the account walk
  expect ``ReadBoundsRegression.walkFromFirst false
  expect ``ReadBoundsRegression.walkAfterOne true
  expect ``ReadBoundsRegression.fourSteps true (helper := some (step, false))
  expect ``ReadBoundsRegression.sixSteps true (helper := some (step, true))
  expect ``ReadBoundsRegression.sixThenData false (helper := some (step, true))
  expect ``ReadBoundsRegression.sixThenDataInline true (helper := some (step, false))
  -- 2. the account size
  expect ``ReadBoundsRegression.sizeInHelper false (helper := some ("ReadBoundsRegression.sized", true))
  expect ``ReadBoundsRegression.sizeInHandler true (helper := some ("ReadBoundsRegression.sized", true))
  expect ``ReadBoundsRegression.sizeShort false
  -- 3. the clock
  expect ``ReadBoundsRegression.noClock true (syscall := some ("sol_get_clock_sysvar", false))
  expect ``ReadBoundsRegression.withClock false (syscall := some ("sol_get_clock_sysvar", true))
  logInfo "read-bounds regression: 11 of 11 verdicts as expected"
