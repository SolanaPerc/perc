# Security

The deployed trading engine is experimental and has not received an independent security review. This repository contains client code and research, not a guarantee of funds safety.

## Reporting

Use this repository's **Security → Report a vulnerability** option for sensitive reports. Do not publish an exploit, credentials or affected users' private information in an issue. If private reporting is unavailable, do not disclose exploit details publicly; request a private reporting channel from the repository owner.

Include the affected commit, module, prerequisites, expected behavior, observed behavior and a minimal non-spending reproduction. Do not move real funds or test another person's wallet.

## Boundaries

- No deployment keys or signing service belong in this public package.
- Simulations and fixture tests do not prove economic safety.
- Verify program identity, collateral, feed freshness and transaction outcomes on chain.
- Report automatic fee burns only from confirmed receipts; an enabled site-managed wallet is not a trustless lock or evidence of a burn.
- Lean proofs cover their model assumptions, not the entire mainnet trading system.

See [Independent review scope and incident response](docs/perc-security-review.md). It covers walletless custody, transaction reconciliation, oracles, fee wallets, permissions and economic loss paths; it is not a completed independent audit.

No response-time guarantee or bug-bounty payment is offered by this document.