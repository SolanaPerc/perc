# Where PERC stands, in plain words

PERC is early, experimental software. **Nobody independent has audited it.** Do not deposit money you cannot afford to lose.

## What is live

[SOL's market](sol-market.md), a beta that is open to everybody since 2 January 2027. Nobody can change its four programs. Bitcoin is coming.

Seven earlier programs on Solana mainnet. Five are Anatoly Yakovenko's Percolator engine code, used unchanged. Two are PERC's own: price accounts and metric feeds.

Two more of PERC's own, governance and Farms, are [closed](deployments.md#closed-programs). Nobody had anything in them. Their source and proofs stay in this repository.

PERC is independent. It is not affiliated with or endorsed by the engine's author, Solana Labs or the Solana Foundation.

On the site, [swaps](perc-swap-check.md) and the [transaction reader](perc-reader.md) are open to everybody.

## Who can change it

| | Programs |
| --- | --- |
| **Nobody can change these** | The four programs of [SOL's market](sol-market.md); Core, Price link, Pool, Trading vault, Price accounts |
| **One PERC key can replace these** | Trading vault (patched), Metric feeds |

One key is a single point of failure. The plan is to move it to a hardware wallet, then require more than one approval, and to give up the right to change a program once it is finished and reviewed.

## What a proof means here

A proof shows that a stated rule holds for every case the rule covers. It does not show that the rule is the right one, that prices are correct, that keys are safe, or that the product cannot be hacked.

| Part | Proved | Not proved |
| --- | --- | --- |
| Percolator engine | Upstream publishes its own proofs and says what they leave out | PERC adds no proofs to the engine |
| Price programs (Rust) | Rules of a written model of each program | That the compiled program matches the model for every input. It is compared by tests |
| Governance (Lean), closed | The published proofs cover opening a realm (an earlier version of the program) and deciding a proposal | The other actions. |
| Farms, closed | The accounting of one reward round, in a written model | That the compiled program matches the model. It is compared by tests |
| Shared vault | The share accounting, in a written model | Anything about the deployed vault, which runs the engine author's program |
| Transaction reader (Lean) | See its own [repository](https://github.com/SolanaPerc/tx-reader-lean#what-is-proved): what is read is exactly what gets signed, and no instruction is left out | The compilation to WebAssembly and the page around it. Tests only |
| Website, hosted services | Nothing | Everything. Tests only |
| Price program of SOL's market (Lean) | See its own [repository](https://github.com/SolanaPerc/perc-pool-oracle/tree/684183175bd505c13d73b6cddc5eaa1d88e4512d/many-coin): the theorems, and a kernel proof that ties the compiled file to its source | What the repository lists as assumptions. No outside audit |

Every statement, with its assumptions: [proof coverage](perc-proof-coverage.md).

## Mistakes we found in our own work

AI agents review and attack our work, and we publish what they find about finished work. This does not replace an audit.

- **Oracle, December 2026:** a review by OpenAI's Codex listed 14 problems in the oracle prototype, and we confirmed all 14. Several descriptions claimed more than the theorems said. One test claimed that honest readings up to 65 slots apart were safe; with other starting moments 65 is not. All of them are corrected: [every finding, and those of two later AI reviews](https://github.com/SolanaPerc/perc-pool-oracle/blob/main/STATUS.md#outside-ai-review).
- **Toolkit report, December 2026:** we reported a bug in lean-svm with a wrong file count and called a build passed too early. [We corrected it in public](https://github.com/aeyakovenko/lean-svm/issues/285#issuecomment-8201983926).

## Security problems

We publish the details of a security problem after its fix is live, not before. To report one privately, use [private vulnerability reporting](https://github.com/SolanaPerc/perc/security/advisories/new).

## Check it yourself

```sh
sh scripts/verify-programs.sh   # do the live programs match the recorded ones?
sh scripts/verify-all.sh        # rebuild the proofs and run the tests
```

The first needs no keys and no Solana tools. Neither shows that the code is safe.
