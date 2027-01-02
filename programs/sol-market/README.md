# The four programs of SOL's market

What runs under [SOL's market](../../docs/sol-market.md), where its source is public, and how to build it again. Nothing is
copied here: every source stays in its own repository, and [`build.sh`](build.sh) fetches it at one fixed commit.

| Program | File | Source | SHA-256 |
| --- | --- | --- | --- |
| Engine | `percolator.so` | [percolator-lean](https://github.com/aeyakovenko/percolator-lean/tree/180dce3ece8ade85313d5607bf4f3f2172688afe) at `180dce3e`, `Percolator.Core.Program` | `162f869f5a92e4390f02430f44f82d62a53ebd0dd1cb68b3efef909b45636591` |
| Price link | `oracle_adapter.so` | the same commit, `Percolator.OracleAdapter` | `3d9febbb2cc9b8ba5ae161df5826618acc0d233a4b49fe23670e24e5ff2af8b8` |
| Pool | `propamm.so` | the same commit, `Percolator.PropAmm` | `14b7c4ad7c496d0c9cfcadc3e1867f7834c814d29ee15f79153c246630a3ffe3` |
| Price program | `any_oracle.so` | [perc-pool-oracle](https://github.com/SolanaPerc/perc-pool-oracle/tree/684183175bd505c13d73b6cddc5eaa1d88e4512d/many-coin) at `68418317`, folder `many-coin` | `8b0e1a504b70a417e2b65fb4fd0ec1a8cda60ca0f4b363d8323309cd77a64015` |

The engine, the price link and the pool are Anatoly Yakovenko's work, unchanged; his repository names the same three sizes
and fingerprints in its `programs.json`. The price program is PERC's own. All four are written in Lean 4 and compiled with
[lean-svm](https://github.com/aeyakovenko/lean-svm).

## Build them

```sh
bash programs/sol-market/build.sh
```

You need `git`, `sha256sum` and [elan](https://github.com/leanprover/elan), which fetches the right Lean by itself. The
script uses no key and sends nothing. It works in `engine/`, `price/` and `built/` inside this folder, which git ignores. By
hand, the steps are:

1. Fetch percolator-lean at `180dce3ece8ade85313d5607bf4f3f2172688afe`.
2. `lake build Percolator.Core.Program Percolator.OracleAdapter Percolator.PropAmm lean-svm:lean-svm`
3. `lean-svm build` for each of the three, with `--certify`.
4. Fetch perc-pool-oracle at `684183175bd505c13d73b6cddc5eaa1d88e4512d` and run `bash scripts/build-programs.sh any_oracle`.
5. `sha256sum -c ../SHA256SUMS` in `built/`.

On 2 January 2027 PERC ran the script in an empty folder on one Linux machine, with `LEAN_NUM_THREADS=8`. It took 48 minutes,
most of it for compiling lean-svm with its proofs, and all four fingerprints matched. Without that setting Lean uses every
core of your machine.

Then compare the same fingerprints with what Solana runs:

```sh
PERC_MANIFEST=docs/sol-market.json sh scripts/verify-programs.sh
```

## Proofs

- **The price program.** Its [folder](https://github.com/SolanaPerc/perc-pool-oracle/tree/684183175bd505c13d73b6cddc5eaa1d88e4512d/many-coin)
  has the theorems, what they assume, and a kernel proof about this exact file: that the compiled bytes do what the Lean
  source says. That folder's README was written before the market opened and still calls the program a prototype.
- **Engine, price link and pool.** The proofs are their author's, in his repository, with what they leave out. PERC adds none.

A matching fingerprint shows which source a program was made from. It does not show that the source has no mistakes. There
has been no outside audit of the programs or of the website.
