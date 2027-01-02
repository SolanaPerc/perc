# Security

Nothing PERC runs has received an independent security review or audit: not the upstream trading engine, not the vault, and not PERC's own metric-feed and price-account programs. This repository contains client code, program source and research, not a guarantee of funds safety.

Two deployed programs can still be replaced by a single key PERC holds. Roles, trust boundaries and what is and is not proved are in the [threat model](docs/threat-model.md); addresses are in [deployments](docs/deployments.md).

## Supported versions

Only the `main` branch and the program versions listed in [deployments](docs/deployments.md).

## Reporting

Use this repository's **Security → Report a vulnerability** option for sensitive reports. Do not publish an exploit, credentials or affected users' private information in an issue. If private reporting is unavailable, do not disclose exploit details publicly; request a private reporting channel from the repository owner.

Include the affected commit, module, prerequisites, expected behavior, observed behavior and a minimal non-spending reproduction. Do not move real funds or test another person's wallet.

## Bug bounty

Open since 2 January 2027. Prizes are paid in USDC on Solana, up to $2,000 in total; when that is used up, the page below says that the bounty is paused.

| Prize | For |
| --- | --- |
| $1,000 | A way to steal other people's money or lock it up |
| $250 | A bug that makes someone lose money they should not lose |
| $50 | A smaller real bug: a wrong number about someone's money, or something that stops people trading, depositing or taking money out |

Report it privately as above, use only your own money and accounts, and keep it private until it is fixed. The first clear report gets the prize. Problems that are already known or public do not count. Full rules: <https://solanapercolator.com/report-bug>.

## In scope

- The client in `src/lib`: a builder that produces a transaction different from what its rules state, or a parser that accepts a hostile account.
- The program source under `programs/` and the deployed bytes built from it.
- The Lean packages: an unsound statement, a hidden axiom, or a theorem that does not say what the documents claim.
- A document that claims more than the evidence shows.

The hosted website and its services are not in this repository; report problems with them the same way.

## Boundaries

- No deployment keys or signing service belong in this public package.
- Simulations and fixture tests do not prove economic safety.
- Verify program identity, collateral, feed freshness and transaction outcomes on chain.
- Report automatic fee burns only from confirmed receipts; an enabled site-managed wallet is not a trustless lock or evidence of a burn.
- Lean proofs cover their model assumptions, not the entire mainnet trading system.

See [Independent review scope and incident response](docs/perc-security-review.md). It covers walletless custody, transaction reconciliation, oracles, fee wallets, permissions and economic loss paths; it is not a completed independent audit.

No response-time guarantee is offered by this document.
