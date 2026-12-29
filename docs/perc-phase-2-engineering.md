# Phase 2 engineering and release boundaries

PERC: Toly’s Lean Percolator, open to everyone. Extend the existing engine and client rather than replacing functioning features. No financial-contract deployment, real-money testing, sensitive operational setting change or announcement is authorized by this document.

## Implemented in this source revision

- Dependency-free TypeScript HTTP SDK 0.2.0: typed v1 methods, exact decimal conversion, cancellation, request timeout, typed errors, bounded market/trade pagination. Source distribution, not an npm release.
- OpenAPI response schemas for markets, pools, prices, trades, coins and metadata, nullable amounts and the actual price-history page limit.
- Analytics and Transparency: database counts of confirmed saved events, chain-read pool capital and locked margin in separate currencies, market inventory/open interest/insurance, feed health, recorded keeper receipts. Missing or capped coverage is labelled.
- Compact trading layout: chart beside order entry, recorded-history ranges, price limits and indicative fees. Quote rehearsals now refresh when sizing mode or leverage changes. Normal mainnet controls disable research-only 100x; engine settings and existing accounts are untouched.
- Source-linked Lean theorem explanations with assumptions and limits; program fingerprints distinguish bytes from verified source builds and independent audits.
- Shareable coin search/venue/sort state with stable ordering by confirmed launch date or ticker. pump.fun/SOL and Meteora/PERC remain distinct.
- Walletless receiving-address and recovery-reference visibility, no reuse warning, and explicit server-controlled signing/temporary custody. No new signing permissions or deadline policy.
- Updated margin/coin-launch/approval documentation, incident-response procedure and independent audit scope.

## Added 28 December 2026, 03:10 UTC

- Liquidation runner telemetry: every finished look is saved (start, end, positions looked at, sends, reason it stopped, whether it failed). Analytics and `/stats` show the last finished check and the count over 24 hours. Reaction time to one position is still not measured. Schedule, keys and signing are unchanged; the note is written after the look and cannot alter it.
- Pool history: each verified pool's capital, locked margin and own position are read from Solana about once an hour and saved; `/markets/{market}/pool-history` returns them. Deposits and withdrawals are not yet separated, so no return or APY is derived.
- Whole-record totals per margin coin from one database aggregate: markets, orders, liquidations, distinct signing wallets, recorded volume. Project test wallets are included and labelled. Deposits, withdrawals and fee claims are indexed from each exchange account (`percCashRead`), so the record is also split between the published test wallets and all other wallets, each pool states its result net of its owner's own deposits, and fee income is claimed payouts plus the unclaimed amount read from the market account.
- Live trades as resumable server-sent events (`/stream`), reading the same saved records as the trade list. Not a WebSocket.
- Build provenance statement and a shared liquidity vault design, both documents only: see `perc-build-provenance.md` and `perc-shared-vault-design.md`.

## Added 28 December 2026, 05:25–06:20 UTC

- Waiting orders (limit, stop, take-profit) for PERC accounts: pure rules, a five-minute runner that compares with the fresh feed price, saved-before-send, and exits cut to the position read from the chain. The engine's order has no reduce-only flag, so an exit can open a small opposite position if the position changes before it lands (`docs/perc-state.md`). A stop filled with real money.
- Two-step sign-in for PERC accounts, enforced on the server for signing, withdrawing, key export and saving a waiting order.
- Practice trading, alerts, favourites and recent markets, full-screen chart, liquidation estimate before sending: device-side, no signing.
- PERC coin page read from the mint account.
- Shared vault and Fair Launch: 13 Lean theorems (`programs/perc-vault`) and matching tested arithmetic, calculator pages. No program built from those rules and no deployment of them. Separately, the engine author's `PercolatorVault` program is deployed on mainnet at `37e2nhoxrzRPFysHd7F3kTva1k1BHu9u1GUQeUHDSmTp`, byte-matched with no upgrade key, and unused: no vault opened, no deposits, and it must not take public deposits. (Later: a patched vault program was deployed and one capped vault opened on 29 Dec 2026; see `docs/deployments.md`.)
- Engine rebuild: upstream revision `a0f07682` compiled to the three mainnet fingerprints byte for byte (`docs/perc-build-provenance.md`). Not repeated by an outside party.
- Real-money click-through of the site's screens with receipts; one live call to the agent endpoint.

## Competitor evidence and original priorities

Public pages were inspected on 28 December 2026. These are their published descriptions, not independently verified executions or security claims.

| Source | Published capability worth investigating | PERC response |
| --- | --- | --- |
| [Percolator guide](https://percolator.trade/guide) and [home](https://percolator.trade/) | Coin-margined token markets, market tiers, crank service and several price modes; home says devnet v2, no mainnet date and external audit before mainnet | Maintain actual network/price-source distinctions. Never copy its advertised funding or liquidity support into PERC without engine evidence. |
| [Percolator developer page](https://percolator.trade/agents) | A named shared SDK, trade-history indexing and WebSocket reliability as development areas | Original read-only HTTP SDK and reproducible tests; no claim of npm publication or streaming parity. |
| [HWAN terminal](https://hwan.io/percolator?m=btc) | Compact order preview with fee, liquidation estimate and Coinbase 15-minute reference chart | Place PERC execution controls alongside its own recorded chart; label external reference data rather than presenting it as native liquidity. |
| [FOOLPROOF docs](https://foolproofperps.fun/docs) | Account collateral across positions, queued vault withdrawal, burn auctions, source revisions and verification commands | Research separately. PERC's per-market accounts and launcher-owned pools do not acquire those capabilities by changing the interface. Explain proof assumptions and deployment provenance without claiming a stronger audit. |

These pages are not an exhaustive executable comparison. Invite-gated/private interfaces, deployed behavior and independent audits were not verified. PERC should differentiate through accurate receipts, recoverable workflows, source clarity and integration quality, not copied screens or artificial activity.

## Responsible market expansion

SOL, BTC, ETH, JUP, JTO, PYTH and gold are in the existing Pyth catalogue. An address in the catalogue is not reliable availability. The site shows the actual age; stale feeds block launches/orders. Gold can pause when its underlying market is closed. Wrapped Bitcoin and selected other pool-priced coins use their explicitly allowlisted pool and PERC-posted custom feed, not independent oracle trust.

Before describing a new market as tradable: verify source account ownership, freshness/confidence across busy and quiet hours, lot/decimal arithmetic, pool depth and manipulation exposure, max-fill/spread/margin parameters, executable rehearsal and liquidation/reconciliation. No new allowlist or funding changed in this revision. BTC/ETH oracle service access and new real-money launches require separate owner approval.

## Earn research: no shared vault deployment

Public provisioning requires a separate independently reviewed design: exact shares, marked inventory, deposit eligibility, loss allocation, withdrawal queue, unsettled debt, fee accounting, insurance boundaries, griefing resistance and settlement tests. Existing pool owners can manage their own engine account; a liquidity request is not a share or entitlement.

Historical returns need beginning/end equity plus exact deposits/withdrawals, fees and inventory valuation. Balance change alone is not yield. Neither annualize one controlled trade nor treat the launcher's trade-fee destination as the pool's earnings. No shared vault, APY or guaranteed return is introduced.

## Keeper reliability investigation

The existing runner rehearses, saves a signed move before sending, reconciles unsettled moves and closes a takeover in the same transaction. The UI reads configured enablement and saved receipts, not proof of continuous service. Last check and monitoring latency are not persisted; these remain unknown.

Next operational work needs a reviewed telemetry schema for check-start/check-end, feed failures and simulation refusals, plus idempotent reconciliation tests under dropped RPC responses. Account subscriptions and RPC redundancy are candidates, not implemented coverage. Do not tighten schedules, fund keys or raise leverage merely because a dashboard exists. The current five-minute schedule is unchanged.

## API reliability and streaming

Use readAt for response time, snapshotAt for position time, feed age for executable-price freshness and confirmed receipt time for events. Capped inventory must not become a protocol total. Cursor histories preserve gaps. Offset lists can shift as launches arrive; retain IDs and deduplicate.

The current HTTP API stays read-only and requires no key. Poll at least five seconds apart. There is no standard server rate-limiting primitive or guaranteed quota; an ad-hoc limiter requires an explicit trade-off decision. Do not claim a published quota. WebSocket/streaming requires bounded subscribers, resumable event IDs, cancellation, provider-budget review and infrastructure support; no API WebSocket endpoint is introduced here.

## Unfinished evidence, not invented metrics

- Genuine external traders versus project tests: needs complete wallet classification with documented exclusions; public addresses alone are not proof of unrelated users.
- Whether a wallet outside the published test receipts is an independent user cannot be established from the chain; such wallets are reported only as "other wallets".
- Keeper uptime/latency: needs durable check telemetry, not a boolean switch.
- Source-to-deployed-byte correspondence: needs pinned compiler/upstream/build inputs and reproducible output; fingerprints alone are insufficient.
- Full security audit: requires independent reviewers and the exact audit scope below. Source/unit tests are not an audit.

## Next priorities, in order

1. Extend pool results from a since-launch figure to period returns once enough hourly readings exist.
2. Add reviewed keeper check telemetry and isolated RPC-loss/reconciliation tests before considering subscription monitoring or greater leverage.
3. Build a reproducible program manifest with exact upstream revision, compiler, deployment receipts and independent rebuild instructions.
4. Independent audit of walletless custody, transaction binding, oracle trust and economic loss paths before handling substantial funds.
5. Only after these gates: broader reliable markets, independently reviewed shared liquidity and resumable public streaming.

Website release and announcements remain separate owner approvals.

## Exchange workspace update — 28 December 2026

The presentation now uses a top navigation bar, text-only mobile navigation, compact market tables, a chart-led trading terminal, order entry alongside the chart, and account/market activity below. Market and coin launch forms use a configuration panel with a separate fixed-rule summary. Engine explanations remain available below market configuration. Earn retains its owner-only pool restrictions, request form and withdrawal disclosures. The PERC/USDC collateral choices and Lean Percolator identity are unchanged.

Site-held PERC accounts coexist with external-wallet connections. Username/password sign-up creates an account address; the server signs for the signed-in account. Account actions still require sufficient balances and Solana confirmation: no claim of guaranteed instant settlement. Sign-up and empty-balance withdrawal refusal have been exercised; no real-funded trade through a site-held account has been verified. Private account records and signing infrastructure are not part of this public client export.

The four temporary sign-up accounts used for browser checks were removed after confirming zero finalized SOL, no token accounts, no transaction history and no saved signing records. No funds moved. This presentation update is not itself a website publication.

The home background now uses realistic blue mountain artwork instead of the pixel sea. The small home attribution reads “Inspired by Toly’s Percolator. Built on Lean.” The core PERC message, live market card, navigation and financial rules are unchanged. Independence and risk explanations remain elsewhere.

Home shortcuts use an explicit text-and-arrow layout after removing their decorative icons, preventing the text from occupying the former icon column on desktop and mobile.


## Account workspace — 28 December 2026

The account page now groups asset balances and money actions, with real SOL/USDC/PERC logos. Additional held SPL and Token-2022 tokens are read from both token programs; withdrawals use the chain-read source, decimals and program. Swap selection accepts held input tokens and an arbitrary output mint, subject to a real Jupiter route, exact input/outputs and a rehearsed minimum. Unknown token names are not invented. Perpetual trading still requires a launched PERC market. Private account signing remains outside this curated public export. This update is not a real-funded account test or website release.

## Audit, verification and agents — 28 December 2026

See `perc-audit.md` for the inventory. Added: a proof registry by kind of evidence with a separate list of what is not proved; API endpoints `/programs`, `/proofs`, `/research`, `/status`, `/transactions/{signature}`; a status page of measurements without uptime claims; a read-only MCP server for AI agents (`perc-mcp.md`); CI for both Lean packages, with the on-chain Lean sources now public. A PERC account completed a real-money round trip through the site's signing code; holders can export their key after re-entering their password. The site shows a note that a mobile app is planned; no app exists yet. Not a website release.
