# The check of a swap before the wallet is asked

A swap transaction is built by somebody else: a swap service answers with bytes, and the wallet signs them.
[`src/lib/perc-swap-check.ts`](../src/lib/perc-swap-check.ts) decides whether a wallet may be asked at all. It believes
nothing that the service says about its own transaction. Two proofs are needed, and either one alone refuses.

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

```sh
bun install --frozen-lockfile
bunx vitest run src/test/perc-swap-check.test.ts
```

## What it does not say

- Whether the price is good. The check holds the swap to the least amount that the page showed; it does not judge that amount.
- What the chain looks like when the swap lands. The practice run is of the moment before signing. The first proof does not
  depend on it: the swap program itself enforces the least amount in the instruction.
- That the swap programs are right. They are other people's programs, and they can be upgraded.
- That the RPC endpoint is honest. The second proof is only as good as the endpoint that ran it; the first needs it only
  for the lookup tables.
