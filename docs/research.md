# Lean governance research

The `programs/perc-governance` package models conditional-market governance in Lean 4. It is separate from the mainnet perpetual trading engine.

## Build

Install Lean using elan, then run:

```sh
cd programs/perc-governance
lake build --wfail
cd onchain && lake build --wfail
```

The second command builds `PercChain`, the governance program written on `lean-svm` at the commit `percolator-lean` pins, with its proofs and axiom audit. It is not deployed.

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

Proofs establish properties of the definitions and assumptions in this package. They do not audit the deployed Solana engine, its economic parameters, oracle sources, wallets or hosted services. There is no deployed governance program or trading integration in this repository.

When changing a model definition, rebuild all imported proofs and document any changed assumptions. Do not describe a local theorem as a proof of end-to-end trading safety.