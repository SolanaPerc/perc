import PercGov.Promises

/-!
# A worked example, checked by Lean

Margin 3%, at least 100 slots read, a price moves at most 5 per observation. A proposal opens in slot 1000 for
200 slots, both markets at 1000.
-/
namespace PercGov.Example

def rule : Rule := { marginBps := 300, minSlots := 100, step := 5 }
def opened : Proposal := Proposal.open 7 1 42 99 1000 200 1000

/-- The pass market climbs to 1100 over twenty reports, the fail market stays: the proposal passes. -/
def climbs : Proposal := (List.range 20).foldl (fun p i => p.observe rule (1010 + 9 * i) 1100 1000) opened
example : (climbs.finalize rule 1200).map (·.passed) = some PASSED := by decide

/-- One huge price in one report moves the counted price by 5 only: the proposal fails. -/
def spike : Proposal := opened.observe rule 1199 1000000 1000
example : spike.pass.last = 1005 := by decide
example : (spike.finalize rule 1200).map (·.passed) = some FAILED := by decide

/-- Nobody trades: it fails. Nobody can decide before the end, and nobody can decide twice. -/
example : (opened.finalize rule 5000).map (·.passed) = some FAILED := by decide
example : opened.finalize rule 1199 = none := by decide
example : ((climbs.finalize rule 1200).bind (·.finalize rule 1300)) = none := by decide

end PercGov.Example
