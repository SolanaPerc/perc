# Security

The deployed trading engine is experimental and has not received an independent security review. This repository contains client code and research, not a guarantee of funds safety.

## Reporting

Use this repository's **Security → Report a vulnerability** option for sensitive reports. Do not publish an exploit, credentials or affected users' private information in an issue. If private reporting is unavailable, do not disclose exploit details publicly; request a private reporting channel from the repository owner.

Include the affected commit, module, prerequisites, expected behavior, observed behavior and a minimal non-spending reproduction. Do not move real funds or test another person's wallet.

## Boundaries

- No deployment keys or signing service belong in this public package.
- Simulations and fixture tests do not prove economic safety.
- Verify program identity, collateral, feed freshness and transaction outcomes on chain.
- Automatic fee burns remain unavailable; a site-managed wallet is not a trustless lock.
- Lean proofs cover their model assumptions, not the entire mainnet trading system.

No response-time guarantee or bug-bounty payment is offered by this document.