# Threat model and security assumptions

Scope: the mainnet programs in [deployments](deployments.md), the client in `src/lib`, and the hosted services
that hold keys. No independent audit or review of any part has been done, and this document is not one.

## Assets

| Asset | Where it sits | Who can move it |
| --- | --- | --- |
| Trader margin | Core program accounts of a market | The trader (withdraw what is free); the engine on liquidation |
| A market's pool | Pool account owned by its launcher or by a vault | The launcher, or the vault program for vault-backed markets |
| Vault deposits | Patched vault program | Depositors through the program's rules; **and whoever holds the upgrade authority, by replacing the program** |
| Governance stakes and pool money | Governance program vaults | Participants through the program's rules; **and the upgrade authority** |
| Farm stakes | Farms program | Stakers; **and the upgrade authority** |
| Fees of a burn market | Burn wallet's token account | The site-held burn key |
| PERC account balances | A wallet whose key the hosted site derives | The account holder through the site; **and the site** |

## Privileged roles

| Role | Address | Held by | Power | Bound |
| --- | --- | --- | --- | --- |
| Upgrade authority | `7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB` | PERC, one key, no multisig, no timelock | Replace the code of governance, the patched vault, metric feeds and Farms | None on chain. It has no power over Core, Price link, Pool, the first vault or the coin price accounts, which have no authority |
| Coin price poster | derived, see `programs/perc-feed` | Hosted site | Sets the price every coin market on PERC's price accounts trades at | Engine staleness limit and per-update price step only |
| Metric poster | derived, see `programs/perc-metric` | Hosted site | Sets each metric feed's number | The feed's stored bounds and maximum move per post |
| Liquidation runner | `Df8ZJ7PTKmrTwxLsDurw2osqZLzZbNUMgqjaFyoqVLrQ` | Hosted site | Liquidate or take over accounts the engine judges under margin | The engine refuses a healthy account |
| Burn wallet | `AiuArpbT8trMWLguuK6oY2MdrGYFZRgHqRNmeCFTKiv9` | Hosted site | Claim fees of burn markets | Cannot touch pools or margin; the swap-and-burn is conduct, not a lock |
| pump.fun fee wallet | `FRSMefEiyVicsqrnh2JMGDf2soivjknXgr9YQQCivaTh` | Hosted site | Collect creator fees of coins launched from the site | Same: conduct with receipts |
| PERC account signer | per account, derived | Hosted site | Sign for username-and-password accounts | Custodial by design; users may export the key |
| Market launcher | each market | Its launcher | Owns and can withdraw the pool not backing a position; receives Dev-market fees | Cannot change leverage, fee, price source or fee recipient after launch |
| Realm opener | governance realm | PERC's deploy wallet opened the first realm | Fixed the realm's terms at opening | Terms are stored in the realm account and read by the program |

All site-held keys derive from one sealed seed. Compromise of the hosted environment compromises every row marked
"Hosted site" and the upgrade authority.

## Trust boundaries

1. **Chain boundary.** Only what a program checks is enforced. `docs/perc-deployment.json` lists
   `protections.programEnforced` apart from `protections.siteEnforced`; a site rule (leverage choices, the
   stale-price launch guard, the two-minute feed pause) does not bind someone who builds their own transaction.
2. **Client boundary.** This repository builds unsigned transactions and parses accounts. A caller must supply
   verified accounts, rehearse before signing and confirm afterwards. Nothing here sends.
3. **Hosted boundary.** The website, database, runners and posters are not in this repository and cannot be
   verified from it. Their conduct is visible only through on-chain receipts.
4. **Upstream boundary.** Core, Price link, Pool and both vault programs are the engine author's code. PERC
   rebuilt the three engine programs to the deployed bytes; it did not review them.
5. **External data.** Pyth (prices), the USDC issuer (can freeze accounts), Jupiter and Orca (swap routes and pool
   prices), pump.fun and Meteora (coin launches).

## Threats considered

| Threat | Current answer | Residual risk |
| --- | --- | --- |
| Upgrade key stolen or misused | None on chain | Total loss of funds in the four replaceable programs. Mitigation would be a multisig, a timelock or removing the authority; none is in place |
| Site-posted price is wrong or withheld | Staleness limit; bounded move per post | A trader on a coin or metric market trusts the poster completely within those bounds |
| Engine stale-price band ([migration](perc-stale-price-migration.md)) | Site refuses launches inside the band; a read-only monitor watches live markets | Not fixable in place: the engine has no authority. A market can fall into the band, or be created there outside the site |
| Thin governance pool pushed by one side | Burned buy fee required for a pass, thin-pool margin, close-hold, reference-price rebasing | It is a price on passing, not a wall; see `perc-governance-pools.md` |
| Unsafe account reads in the governance program | Per-handler read-bounds checks for five handlers; account proofs for two | No whole-program certificate; the remaining handlers are unproved |
| Launcher withdraws the pool | Disclosed; measured on a private chain | A market can be left without liquidity while no position is open |
| Malformed or hostile accounts passed to the client | Parsers check owner, length and layout; builders are compared byte for byte with the vendored client | Callers who skip `percPoolProblem` or the rehearsal lose these checks |
| Oracle outage | Orders wait while a feed is stale | Positions cannot be closed through the site meanwhile |
| Hosted service outage | Markets stay usable from any client built on this repository | Liquidations, burns and waiting orders stop |
| Supply-chain change in dependencies | Lockfiles for Bun, Cargo and Lake are committed; CI installs with the frozen lockfile | Dependencies themselves are not audited |

Out of scope: wallet malware, phishing, RPC providers lying about state (use your own RPC with the verify script),
and economic attacks on a market's parameters chosen by its launcher.

## Formally proven and not

| Statement | Status |
| --- | --- |
| Properties of the `PercGov` model (TWAP bounds, decisions, conditional settlement, pool arithmetic, machine-word refinements) | Proved in Lean 4.36.0, built with warnings as errors in CI |
| Properties of the `PercVault` share-accounting and Fair Launch models | Proved in Lean; **model only**, the deployed vault is upstream's program and is not derived from it |
| Governance ops 0 and 29: who may call and what changes | Proved over the toolkit's transaction model |
| Governance ops 21, 24, 25, 26, 30: reads stay inside account bounds | Certified per handler by the toolkit's checker |
| Remaining governance handlers; whole-program read bounds | **Not proved** |
| The compiled governance bytes equal what the Lean source compiles to | Reproduced in CI and compared by SHA-256; trusts the lean-svm compiler |
| The deployed governance bytes equal the compiled bytes | Checkable by anyone with `verify-programs.sh` |
| The engine programs match upstream source at the pinned revision | Rebuilt by PERC; **not repeated by anyone outside** |
| The engine is correct or safe | **Not established by PERC.** Upstream's own proofs are upstream's claims |
| The Rust programs (price accounts, metric feeds, Farms) | Tests only; no proofs |
| Economic safety of any market, pool or governance decision | **Not established** |

## Assumptions

Solana executes programs as specified; SHA-256 collisions are infeasible; the Lean kernel and the `lean-svm`
compiler are sound; Pyth publishes honest prices; the USDC issuer does not freeze market accounts; the sealed seed
behind the site-held keys is not disclosed.
