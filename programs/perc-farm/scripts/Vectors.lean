import PercFarm.Rewards

/-- Six decimal natural numbers per input line. Print the corresponding reward in base units. -/
def main : IO Unit := do
  let input ← IO.getStdin
  repeat
    let line ← input.getLine
    if line.isEmpty then break
    match (line.trimAscii.toString.splitOn " ").map String.toNat? with
    | [some b, some s, some n, some a, some d, some t] =>
      IO.println (PercFarm.reward b s n a d t)
    | _ => throw (IO.userError "expected: budget stake total start duration slot")
