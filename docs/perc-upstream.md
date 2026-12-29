# Deployed engine versus upstream

Generated 2026-12-28T07:13:48.379Z by `scripts/perc-upstream/track.mjs`. Machine-readable copy: `docs/perc-upstream.json`.

PERC's mainnet engine was built from `aeyakovenko/percolator-lean` at `a0f07682` (2026-12-18). The programs have no upgrade key, so they stay at that revision.

- Upstream head: `26b0e06d` (2026-12-27).
- **PERC's engine is 2,106 commits behind upstream.**
- 624 of those commits have a title naming an area PERC's programs were built from.
- 54 of those also contain a fix-like word. The title list is not a review; what a diff review confirmed is in docs/perc-state.md.

## Programs

| Program | Mainnet address | Deployed SHA-256 | Upstream head SHA-256 | Same bytes |
| --- | --- | --- | --- | --- |
| core | `CD8iXoY6WgHvmmeULEcu1KdecKsEGucxD7YfkGEEnG4H` | `a79323f143268571…` | `66e481611c5b5c29…` | no |
| adapter | `5iwrujMGjp2v1JvYuAnEmEn29BZaaN16E2qN63zSHLFV` | `2b4c1e5a6cffe486…` | `045b7e752a45d960…` | no |
| matcher | `7DeXwEVJwoVtzq2A3ZYBH986NnUhjFX8QaDwoGcAfkrg` | `763e3465f58fa70b…` | `14b7c4ad7c496d0c…` | no |
| vault | `37e2nhoxrzRPFysHd7F3kTva1k1BHu9u1GUQeUHDSmTp` | see vault test notes | not in upstream head | n/a |

The vault program is the 18 Dec 2026 PercolatorVault. Its author patched it on 22 Dec and removed it from the repository on 23 Dec. That first build is deployed at `37e2…SmTp` and unused: no vault is open on it. The author's 22 Dec patch is deployed separately at `56zn…51h7`, and one vault with a 10 USDC cap is open on that one since 29 Dec 2026 (`docs/perc-deployment.json`).

## What this does and does not say

1. It says how far the deployed source revision is from upstream and which upstream commits to read first.
2. It does not say that any listed commit is a vulnerability in PERC's programs. That needs each diff read against the deployed revision; that review has not been done.
3. It does not propose an upgrade. The deployed programs cannot be changed. A new deployment and a migration of markets would have to be designed, reviewed and explicitly authorized.

## Commits by title area (top 15)

| Area | Commits |
| --- | --- |
| other | 779 |
| core | 405 |
| wip | 202 |
| incentives | 49 |
| reward | 45 |
| ops.md | 39 |
| vault | 33 |
| propamm | 27 |
| docs | 20 |
| build | 18 |
| governance | 14 |
| coretrade | 14 |
| rewardhistory | 14 |
| oracles | 11 |
| verify | 10 |

## Reading list: deployed-area commits with a fix-like title (newest first, first 60 of 54)

- `1eb77f72` 2026-12-27 — Core: the offer loops advance with AccountView.nextPassed, which checks the account address first (lean-svm#173)
- `cbd0b939` 2026-12-24 — Core examples: three owners leave after the crash, two of them to one account (#428)
- `ce7c2e34` 2026-12-24 — Oracle adapter: refuse a crank that cannot move the mark (percolator-lean#405, percolator-lean#415)
- `cd29021e` 2026-12-24 — Core: one history on which the premises of Headline, Never, Exit and Program hold together (#386)
- `76b85736` 2026-12-24 — Oracles: one example each for a used, an after-hours and a refused feed (#386)
- `584c768a` 2026-12-24 — Core: an unused name, which the gate refuses
- `ebba6589` 2026-12-24 — Core: takeover examples use the trade fixtures; theorem where the other pages have it; counts
- `0d7b195e` 2026-12-24 — Core: the never page says the markets count exactly what the portfolios hold, in every history (#386)
- `b620865f` 2026-12-24 — Core: Op 23 proofs that were never built: premises and the token condition as the page has them (#386)
- `adf5f03f` 2026-12-23 — Core: what the handlers of Op 11, 23 and 15 show the table, and from it Never 6 and headline 1a (#270, #386)
- `84e38850` 2026-12-23 — Core: an accepted Op 11 is Done, and both owners signed (#386)
- `acec6287` 2026-12-23 — Core: a trade and a takeover keep every market with its rules, keys and status (Never 2 for Op 11, 23, 15) (#270, #386)
- `3a28ea09` 2026-12-23 — Core: a trade and a takeover lend within the limit and move no price (Never 7 and 8 for Op 11, 23, 15) (#270, #386)
- `6fb8787a` 2026-12-23 — Core: the matcher's account is looked at by owner before the call only; Done.stranger is about the answer marker (#386)
- `f4b376d0` 2026-12-23 — core: whole refuses a credit sum above 2^64, as the program does; it always fits
- `69f57982` 2026-12-23 — Core: a market's liquidation fee is at most its maintenance margin, in Sane (#270, #386)
- `2c5afb1e` 2026-12-23 — Core: only the owner takes money out and names a matcher, never 3, for every row, a trade and a takeover (#270, #386)
- `45f3f48f` 2026-12-23 — Core: an allowed takeover is never refused by the calculation: the numbers of sentence 2 (#270, #386)
- `03da7ff8` 2026-12-23 — Core: the matcher's answer is its data; owner and lamports are checked before the call (#386)
- `6d865c84` 2026-12-23 — Core: the never page says that only sentence 3 is open
- `674c06ec` 2026-12-23 — Core: two DEXes are apart, and a vault falls only for its signers
- `245c9e45` 2026-12-23 — core: two traders who can trade never need more than 16 markets passed
- `f3a7e466` 2026-12-23 — core: CanTrade as in the sentences (count and margin bounds); an only-reduce order never opens
- `ebade4a1` 2026-12-23 — core: never sentence 7, a market lends only up to its limit, for every operation of the table (lean-svm#386)
- `2bc83c62` 2026-12-23 — core: the margin windows cannot be longer, one slot more is not covered
- `dbd1563e` 2026-12-23 — core: never 2a to 2d stated without assumptions; import the trade sentence files (lean-svm#386)
- `4368e689` 2026-12-23 — core: never sentence 2d, a market stays until it has ended, from MarketOpStep (lean-svm#386)
- `5d4e621f` 2026-12-23 — core: never sentence 5, what the program records rises by at most the tokens that arrived (lean-svm#386)
- `118c1b69` 2026-12-23 — core: every payment, owner operation, new market, resolve and claim keeps the DEX sane along a history (#386)
- `45e12689` 2026-12-23 — core: every operation but refresh and liquidate keeps ExactCounts in histories
- `ee02e382` 2026-12-23 — core: Limits says lent insurance and pool are never both nonzero, limit 0 lends nothing, payout ratio at most 100% (#386)
- `a780a964` 2026-12-23 — core: SaneOpStep for refresh, liquidate and ClearPosition (#386)
- `321af553` 2026-12-23 — core: the history step of refresh, mode 0 of liquidate and ClearPosition (#386)
- `b32e610b` 2026-12-23 — Core trade: close_in_band with its rounding bound, refused attack pinned to its error, needs naming
- `13995d29` 2026-12-23 — PropAMM: a context keeps its owner and list of markets over any history; shared proof facts in Declared
- `38dd9255` 2026-12-23 — PropAMM: say who the request's maker fields come from, and what an update does not fix
- `cd63034f` 2026-12-23 — PropAMM: after an update the quote has no settings left to refuse; who fills makerSide
- `c0df471b` 2026-12-23 — PropAMM: UpdatePropAmm refuses settings with which a quote could overflow; impact at most 10000
- `279fc87e` 2026-12-23 — Core Ops 2 and 7: what each does to the records, for the sentences of what never happens (#188, #386)
- `838b3557` 2026-12-23 — core: what never happens, and what every operation may do to the records, on the final records (#188, #386)
- `b353a01c` 2026-12-23 — Core Op 23: a trade over several markets that both can afford is never refused, with credit for unpaid gains (#386)
- `193d4345` 2026-12-23 — Core trade: only reduce never turns a position, losses are not hidden, gains both or none, no money is made
- `85886cd3` 2026-12-23 — core: a keyless buffer goes to the reward recipient as before; the table refuses what it does not list
- `e5791f1f` 2026-12-23 — Core Op 7: the owner takes out free money: one declared handler and nine proved sentences (#270)
- `6b380868` 2026-12-23 — Core trade: booking never lowers what a market can pay, or both gains are paid (for credit)
- `3d0bdc2d` 2026-12-23 — Core trade: an order that both can afford is never refused (sentence 17 on the calculation)
- `f016dc0e` 2026-12-23 — Core: say what the compiler cannot do about a choice between two records (#270)
- `e1f6f775` 2026-12-23 — Core: whoever can be taken over is never blocked, whatever the size of the position (#270, #386)
- `3bf29d71` 2026-12-23 — Core: a takeover for everything needed, the parts that never refuse (#270, #386)
- `4920c7f9` 2026-12-23 — Core: a market that never had a price has no young price (#270, #384)
- `7bc9513e` 2026-12-23 — Core: taking a position over in pieces never costs more fee (#270, #384)
- `c2a30677` 2026-12-23 — Vault withdraw: a queued withdrawal is refused for money only when the vault is short (lean-svm#188)
- `cca95d45` 2026-12-23 — Vault pause: say which way the index points, and that an AMM that never quotes takes no positions either (lean-svm#188)
- `59efd19b` 2026-12-23 — vault: a pause takes the markets of the open positions and is refused while a gain is unbooked (lean-svm#188)

## Reproduce

```
bun scripts/perc-upstream/track.ts
```
