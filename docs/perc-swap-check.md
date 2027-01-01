# The check of a swap before the wallet is asked

A swap transaction is built by somebody else: a swap service answers with bytes, and the wallet signs them.
[`src/lib/perc-swap-check.ts`](../src/lib/perc-swap-check.ts) decides whether a wallet may be asked at all. It believes
nothing that the service says about its own transaction. Two proofs are needed, and either one alone refuses.
A proof here is a check that this code makes, tested but not proved in Lean.

## The two proofs

**1. The words.** Every instruction is read, with the addresses from lookup tables filled in. Allowed are only:

| Instruction | Condition |
| --- | --- |
| Fee settings | the priority fee is at most 0.01 SOL when this wallet pays it |
| Opening a token account | when this wallet pays, only for itself |
| Wrapping and unwrapping SOL | only this wallet's own account, at most the amount entered |
| One swap | its fields name this wallet, the two coins, exactly the amount entered, at least the promised least (one unit of rounding is allowed here, none in the second proof), and this wallet's own token accounts |
| A small tip | at most 0.005 SOL in all |

Anything else is refused, also an instruction that the module does not know. A transfer of tokens, an approval, a change of
owner or a second swap is refused. A transfer of SOL counts as a tip and has its limit.

**2. The practice run.** Solana runs the transaction without sending it. A transaction can only change accounts that it names
as writable, so all of those are compared before and after:

- of the wallet's coins only the paid one may shrink, by no more than the amount entered;
- the bought coin grows by at least the promised least;
- no token account of the wallet changes its owner, and nobody gets a right to spend or close it;
- the wallet stays a plain wallet;
- the SOL that goes besides is what the page said the network costs, with 0.0001 SOL to spare and never above 0.02 SOL.

After signing, `swapSameAsk` compares what the wallet gave back with what it was asked to sign. A wallet may add its own
safety checks and set the fee; every other difference is refused. The fee limit is not part of that comparison: read the
signed bytes once more with `swapWordsProblem` and `extras` set, as before.

## From the press of the button to Solana's answer

[`src/lib/perc-swap-run.ts`](../src/lib/perc-swap-run.ts) runs one swap around those two proofs:

1. Both coins are read from Solana: their decimals have to be those that the page counted with. A coin whose amount wallets
   multiply, or that earns interest, is refused, because a wallet would show another amount than Solana counts.
2. Both proofs run. Only then is the wallet asked, and what it gives back is compared and, if it changed anything, proved again.
3. The signed swap is written down on the device first and sent after that, so a reload does not lose it. It is never signed twice.
4. Only Solana says what became of it. When the service reports a success that Solana does not know, the swap is not called
   done. When Solana cannot be asked, the page says that it is not known, instead of "failed".
5. The amount received is read from the balances that Solana recorded with the transaction (`swapCameRead`).

[`src/lib/perc-swap.ts`](../src/lib/perc-swap.ts) holds the page's rules: amounts without rounding up, the least that may
arrive, and the warnings about a coin (who can freeze it, make more of it or take it back; a ticker that only looks like a
known one). [`src/lib/perc-swap-api.ts`](../src/lib/perc-swap-api.ts) asks the swap service, Jupiter, from the visitor's own
browser. [`src/lib/perc-swap-sound.ts`](../src/lib/perc-swap-sound.ts) makes the two short sounds at the end, without a sound
file; they can be switched off.

## How it is tested

`src/test/perc-swap-check.test.ts`, part of `bun run test`. The fixture holds nine real answers of a swap service with
Solana's own practice run of each, recorded on 30 December 2026 and never signed. The wallets that asked are replaced by an
address that nobody holds. The nine cover both kinds of route, a market maker, SOL on either side and a sponsor who pays the
network.

- All nine pass both proofs, with exactly the amount paid and at least the least received.
- Each of the nine is then changed in one way at a time, and every change is refused: one unit more or less, another wallet
  or coin, a transfer, approval, new owner or closing put behind the swap, the swap twice, an account handed over, one unit
  less than asked for, an account missing from the practice run.
- Single cases cover the rest: a delegate, somebody else's right to close, another coin that shrinks, SOL sent away, an
  unbounded fee, another place for what arrives, and a message whose lookup tables are missing.

The run around the proofs has its own tests, with a pretend Solana that answers what the real one answered for the same nine
swaps: `perc-swap-run`, `perc-swap-attack` (wrong, hostile or missing answers), `perc-swap-came` (the amount received),
`perc-swap-mint` (coins that wallets count differently), `perc-swap-sound` and `perc-swap-sound-ends`, and `perc-swap` for the
page's rules. No test sends a transaction.

```sh
bun install --frozen-lockfile
bunx vitest run src/test/perc-swap
```

## What it does not say

- Whether the price is good. The check holds the swap to the least amount that the page showed; it does not judge that amount.
- What the chain looks like when the swap lands. The practice run is of the moment before signing. The first proof does not
  depend on it: the swap program itself enforces the least amount in the instruction.
- That the swap programs are right. They are other people's programs, and they can be upgraded.
- That the RPC endpoint is honest. The second proof is only as good as the endpoint that ran it; the first needs it only
  for the lookup tables.
