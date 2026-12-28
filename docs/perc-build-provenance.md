# Engine program provenance

What is known about the three engine programs PERC uses on Solana mainnet, and what is not. Checked 28 December 2026.

## What can be verified by anyone

| Program | Mainnet address | Program bytes | SHA-256 of the program bytes | Upgrade authority |
| --- | --- | ---: | --- | --- |
| Core | `CD8iXoY6WgHvmmeULEcu1KdecKsEGucxD7YfkGEEnG4H` | 113,664 | `a79323f143268571169ff496118d9e8149e0eb942297a40779e5280d0d947e26` | none |
| Adapter | `5iwrujMGjp2v1JvYuAnEmEn29BZaaN16E2qN63zSHLFV` | 25,152 | `2b4c1e5a6cffe48634e00213b1ff4a4a5c15350a540b7c4b0dc0b957beba4182` | none |
| Matcher | `7DeXwEVJwoVtzq2A3ZYBH986NnUhjFX8QaDwoGcAfkrg` | 35,472 | `763e3465f58fa70bfe94f40ab688420fdfd240a9e89bbb52ea3fa634757990bc` | none |

- The hashes are in `src/lib/perc-mainnet.ts`. `sh scripts/verify-programs.sh` reads each program back from Solana and compares it, with no key. The Proofs page does the same in the visitor's browser.
- With no upgrade authority, the bytes at these addresses cannot be replaced.

## How the bytes got there

1. On 27 December 2026 the Core, Adapter and Matcher programs were read from the Percolator devnet deployment (`6VQXXxrRcVPQbGTkY9qckiauKU2bAGcndA9ev97bLwrM`, `He678eaLf4qjtsp79KoZJ9zXKBqobVvUcuAoJpYY87Ew`, `2Ztf1nm23osPNSEBLzx2Ucn7ih3hwARFziPcZqjrNR7n`).
2. The same bytes were deployed to the mainnet addresses above between 17:20 and 17:24 UTC and the upgrade authority was removed.
3. Each mainnet program was read back and matched the devnet hash.

So the mainnet programs are byte-for-byte copies of a devnet deployment. PERC did not compile them at the time.

## Where these bytes appear in the published source

Found 28 December 2026 by searching the history of the engine's public repository
([aeyakovenko/percolator-lean](https://github.com/aeyakovenko/percolator-lean)) for the three fingerprints.

- Revisions `6ad27d5e` (15 Dec 2026) through `a0f07682` (18 Dec 2026) pin exactly these SHA-256 values and byte
  sizes as the compiled output of three of its programs, in `Percolator/Verify/TypedCertifiedIndex.lean`:

  | PERC name | Upstream target | Size | SHA-256 |
  | --- | --- | ---: | --- |
  | Core | `Percolator.Core.entrypoint` | 113,664 | `a79323f1…947e26` |
  | Adapter (price link) | `Percolator.OracleAdapter.entrypoint` | 25,152 | `2b4c1e5a…ba4182` |
  | Matcher (pool) | `Percolator.OracleAmmMatcher.entrypoint` | 35,472 | `763e3465…7990bc` |

- At those revisions the repository pins its compiler toolkit `lean-svm` at
  `d3694c162d7f2921cbada334524c6052174c962c` and Lean `4.36.0`, and its build script checks the compiled files
  against that index.
- The next revision, `6501db9c`, changes the three values, and the repository's current programs are different and
  larger. PERC therefore runs the engine as it stood on 15–18 December 2026, not its latest version.

Check it yourself, with no key and no build:

```sh
git clone https://github.com/aeyakovenko/percolator-lean && cd percolator-lean
git show a0f07682:Percolator/Verify/TypedCertifiedIndex.lean | grep -n "a79323f1\|2b4c1e5a\|763e3465"
```

This names the source revision and the toolchain. It is the upstream author's own record of what that source
compiles to; it is not PERC's rebuild.

## PERC's own rebuild

Not finished. A rebuild of revision `a0f07682` with the pinned toolkit, from source archives, was started on
28 December 2026; until its three output hashes are published here, treat the paragraph above as the upstream
author's record only.

## What is not established

- **Source to bytes.** No one has rebuilt these bytes from a named source revision. The upstream repository and the Lean toolkit revision it pins are public, but the exact revision, compiler and settings that produced the devnet deployment are not recorded, so a rebuild could differ without meaning anything is wrong. Until a rebuild from a stated revision gives the same hashes, the correspondence between the published source and the running programs is an assumption.
- **Safety.** A matching hash says the bytes are the expected ones. It says nothing about whether they are correct. No outside review has been done.
- **Endorsement.** The engine's author has not reviewed or endorsed this deployment.

## What a reproducible build needs

1. The upstream revision the devnet deployment was built from, stated by its author or found by rebuilding candidate revisions until the hashes match.
2. The exact Lean toolchain, the pinned toolkit revision and the Solana build tool versions.
3. A build in a clean container from only those inputs, giving the three hashes above.
4. The recipe and its output published so a third party can repeat it.

PERC's own price-account program (`programs/perc-feed`) is separate: it is PERC's code, its key is held by the site, and it is not covered by this page.
