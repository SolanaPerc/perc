import LeanSVM.Verify.DispatchRows
import PercChain.Program
import PercChain.Core
import PercChain.Pools
import PercChain.PoolsDecide

/-!
# The program whose prices come from pools

A third entry point, `PercChain.Pools.dispatch`. Ops 0 (open a realm) and 13 (a passed veto) are the handlers of the other two programs. The others are in
`Pools.lean` and have no proofs about accounts, except op 29 (`PoolsDecide.lean`), which is in the checked form and
proved (`PoolsDecideProofs.lean`). There is no op 5 here: a proposal with pools is decided by op 29 only.

  0  open a realm             13  a passed veto takes a proposal back
 20  open a proposal, its vaults and its two pools            21  open a stake
 22  coin or money in         23  coin or money out           24  trade with one side's pool
 25  read the two pools       26  the book takes the outcome  27  a stake is paid
 28  the pools' owner is paid 29  decide: beats the fail side, earned on the pass side, held to the close
 30  write a realm's depth record (least money in a pool, and the extra margin of a thin one)

On Solana mainnet since 29 Dec 2026 (address and fingerprint in `docs/perc-deployment.json`). Tested in LiteSVM (`runner/tests/pools.rs`).
-/
namespace PercChain.Pools

open LeanSVM
open LeanSVM.Input
open LeanSVM.Verify
open LeanSVM.Verify.DslGenericEntry
open LeanSVM.Verify.VerifiedHandler

/-- Op 29, see `poolDecideHandler`. -/
def handlePoolDecide (input : Ptr) : SolanaM Unit :=
  unroll_entry (CheckedDispatch.exactly PoolDecide.count
    (fun i => Handler.entry poolDecideHandler getClockSlot PErr.aliased (input := i)) Err.invalidArgument input)

def rows : LeanSVM.Verify.CheckedDispatch.OpcodeRows :=
  [(0, handleOpenRealm), (13, PercChain.Core.handleVeto), (20, handleOpen), (21, handleJoin),
   (22, handleDeposit), (23, handleWithdraw), (24, handleSwap), (25, handleObserve), (26, handleSettle),
   (27, handleRedeem), (28, handleLpRedeem), (29, handlePoolDecide), (30, handleDepth)]

def dispatch (input : Ptr) : SolanaM Unit :=
  unroll_entry (LeanSVM.Verify.CheckedDispatch.dispatchRows rows PErr.badOp input)

end PercChain.Pools
