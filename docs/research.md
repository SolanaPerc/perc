# Lean governance research

The `programs/perc-governance` package models conditional-market governance in Lean 4 (`PercGov`) and holds the source of the governance program that runs on Solana (`onchain/PercChain`). It is separate from the mainnet perpetual trading engine.

## Build

Install Lean using elan, then run:

```sh
cd programs/perc-governance
lake build --wfail
cd onchain && lake build --wfail
```

The second command builds `PercChain`, the governance program written on `lean-svm` at the commit `percolator-lean` pins, with its proofs and axiom audit. Its pool-priced entry point is deployed on Solana mainnet (address, realm and receipts in [deployments](deployments.md)); the older entry points in `onchain/programs.json` are not.

The `lean-toolchain` file pins Lean 4.36.0. The `PercGov.lean` root imports the model and proof modules.

## Reading order

1. `Twap.lean`: bounded observations and time accumulation.
2. `Decide.lean` and `Proposal.lean`: decision rules and proposal transitions.
3. `Promises.lean`: properties of observations and decisions.
4. `Conditional.lean` and `ConditionalMark.lean`: conditional-market settlement and mark updates.
5. `Connected.lean`: connecting market observations to proposal decisions and settlement.
6. `Machine.lean` and `ConnectedMachine.lean`: machine-word refinements.
7. `Example.lean`: worked model examples.

## Scope

Proofs establish properties of the definitions and assumptions in this package. They do not audit the deployed Solana engine, its economic parameters, oracle sources, wallets or hosted services.

For the deployed governance program, the proved part is narrow: account proofs for ops 0 and 29, and per-handler read-bounds checks for ops 21, 24, 25, 26 and 30. The other handlers are unproved and there is no whole-program read-bounds certificate. The `PercGov` theorems are about the model, not about the compiled bytes. The table in the [threat model](threat-model.md#formally-proven-and-not) keeps these apart.

When changing a model definition, rebuild all imported proofs and document any changed assumptions. Do not describe a local theorem as a proof of end-to-end trading safety.