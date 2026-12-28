# Security review and incident response

The engine is experimental and has no independent security audit. This document is a review scope and procedure, not a completed audit, response-time guarantee or bounty offer.

## Independent audit scope

Pin the exact site revision, vendored engine client, deployed program addresses/hashes, collateral mints, price-source accounts and signing policies. Cover:

- Wallet-signed launch, deposit, order, reduction, close and withdrawal: payer/signers, account binding, mint/owner checks, price limits, simulation, expiry, interrupted multi-transaction approval and confirmed outcomes.
- Oracle source owners, decimals, confidence, slot/time age, pool-price manipulation, stale-feed behavior and maximum movement.
- Pool margin, locked inventory, insurance, bad debt, liquidation economics and finite liquidity under extreme moves.
- Keeper and fee-wallet derivation boundaries, restricted signing, save-before-send, lease ownership, duplicate sends, unknown transaction status and recovery.
- No-wallet custody: immutable receiver, payment address uniqueness, under/over/late/duplicate payments, first-buy nonrepetition, delivered token amount, SOL fees/dust, refund eligibility and unfinished sends.
- Public reads versus private request/contact/token/key records; effective database grants and row policies; authentication and role checks for owner operations.
- Dependency lockfiles, browser/server separation, secret leakage, public endpoint input validation, resource budgets, cancellation and deployment configuration.
- Lean model assumptions separately from deployed bytecode and host integration. No theorem is an entire-system audit.

Use isolated fixtures/private-chain runs for adversarial tests. Do not move production funds or attack third-party wallets. Record critical/high findings, fixes, reproduction and reviewer sign-off before expansion.

## Incident response

1. Preserve evidence: UTC timestamp, program/market/coin addresses, request IDs and confirmed/pending signatures. Never put credentials or private requester data into public tickets.
2. Determine impact using chain confirmation and saved receipts; a transport timeout is not proof of failure. Do not retry a payment blindly.
3. Escalate to the owner with affected flows and evidence. Sensitive setting changes, spend or public announcements require approval. Do not redeploy immutable programs in place.
4. For containment, propose stopping new affected actions, leaving recovery/withdrawal paths accessible where safe, and refusing new sends while unsettled receipts exist. Review exact consequences for already-paid orders before acting.
5. Reconcile all affected signatures before recovery. Verify actual receiver/token balance movements; never infer delivery from a saved status alone.
6. Fix and reproduce in isolation, obtain independent review for security-critical changes, and retest relevant normal and failure paths.
7. Obtain release approval, communicate verified facts only, and retain a post-incident report without private data.

## Reporting

The public repository's Security → Report a vulnerability control is the preferred private channel if enabled. Availability has not been verified by this document. If unavailable, ask the repository owner for a private channel; never disclose exploit details publicly. Include the exact revision, prerequisites, affected accounts, expected/observed behavior and a minimal non-spending reproduction.

No service uptime, security guarantee or automatic reimbursement is promised.