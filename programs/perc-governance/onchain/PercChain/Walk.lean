import LeanSVM.Input
import PercChain.Layout

/-!
# Walking the accounts where the read-bounds checker can follow

The toolkit's read-bounds check (`--certify`, "read-bounds") follows a handler only if it steps through its accounts
itself, after checking how many there are, and if each account-size check is in the handler's own code. The shared
`AccountView.nextCursor` and `Input.parseIxOnly` hide both from it (`scripts/ReadBoundsRegression.lean`). These are
the same steps, word for word, under names the compiler never turns into a shared subroutine.

The check also refuses every write into a buffer from `stackAlloc`, so it refuses the clock syscall and every call
to another program. `clockSlot` reads the slot from the Clock sysvar account instead, which it can follow. For calls
to the token program there is no such way at this toolkit commit.
-/
set_option autoImplicit false

namespace LeanSVM.AccountView
open LeanSVM LeanSVM.Input
/-- `nextCursor`, word for word, under a name the compiler never turns into a shared subroutine. -/
@[inline] def stepIn (acc : AccountView) : SolanaM Ptr := do
  let dup ← rawLoadU8 acc
  if dup == ABI.nonDupMarker then
    let dlen ← rawLoadU64 (acc + ABI.accDataLenOffset)
    let stride := (dlen + ABI.accStrideRoundAdd) &&& ABI.align8Mask
    return acc + stride
  else
    return acc + 8
/-- `Input.skipAccounts`, word for word, on `stepIn`. -/
def skipIn (cursor : Ptr) (remaining : UInt64) : SolanaM Ptr := do
  if h : remaining = 0 then
    return cursor
  else
    let next ← stepIn cursor
    skipIn next (remaining - 1)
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

namespace PercChain
open LeanSVM

/-- The slot, read from the Clock sysvar account (`SysvarC1ock11111111111111111111111111111111`): the account must be
that one, and its first word is the slot. -/
@[inline] def clockSlot (clock : AccountView) : SolanaM UInt64 := do
  AccountView.requireNonDup clock PErr.aliased
  let k := AccountView.keyPtr clock
  SolanaM.require ((← loadU64 k 0) == 0xc974c71817d5a706 && (← loadU64 k 8) == 0xb65e1d6998635628 &&
    (← loadU64 k 16) == 0x5c6d4b9ba3b85e8b && (← loadU64 k 24) == 0x215b5573) Err.invalidArgument
  SolanaM.require ((← AccountView.dataLen clock) >= 40) Err.invalidAccountData
  loadU64 (AccountView.dataPtr clock) 0

end PercChain
