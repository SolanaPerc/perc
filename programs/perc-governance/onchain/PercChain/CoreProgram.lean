import LeanSVM.Verify.DispatchRows
import PercChain.Program
import PercChain.Core

/-!
# The program that reads real Lean Percolator markets

A second entry point, `PercChain.Core.dispatch`. Ops 0 (open a realm) and 5 (decide) are the same handlers as in
`Program.lean`, with their proofs. The others are in `Core.lean` and have none.

  0  open a realm                3  open a proposal and its pair      4  read the two markets
  5  decide                      7  open an account in a pair         8  money in
  9  money out                  10  a fill on one side               11  the pair takes the outcome
 12  an account is paid         13  a passed veto takes a proposal back

On Solana mainnet from 28 to 29 Dec 2026, then replaced there by the pool-priced program. Tested in LiteSVM (`runner/tests/core.rs`, `runner/tests/incentives.rs`).
-/
namespace PercChain.Core

open LeanSVM
open LeanSVM.Input
open LeanSVM.Verify
open LeanSVM.Verify.DslGenericEntry

def rows : LeanSVM.Verify.CheckedDispatch.OpcodeRows :=
  [(0, handleOpenRealm), (3, handlePropose), (4, handleObserve), (5, handleFinalize), (7, handleJoin),
   (8, handleSplit), (9, handleMerge), (10, handleTrade), (11, handleSettle), (12, handleRedeem), (13, handleVeto)]

def dispatch (input : Ptr) : SolanaM Unit :=
  unroll_entry (LeanSVM.Verify.CheckedDispatch.dispatchRows rows PErr.badOp input)

end PercChain.Core
