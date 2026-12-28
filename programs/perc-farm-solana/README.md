# PERC farm program

On Solana mainnet since 28 Dec 2026 at `5D5L4tTaPFKjdQvvg3gc7T3ib2T7f1YLP4kXcTGtYnsT`: 96,232 bytes, SHA-256 `71e1048821eef842d72266d6a78822558711089dc3764feb06c80552395f326d`, read back equal after the deploy (transaction `LC3BMZNLEvoPfVWUakjHDv9qEwSnrw5bVA1v4D9qnsFFzNf3fks5my9yAkMJj2NyJSKQWFz4PkBihpaxPW3hfPu`). PERC's deploy wallet `7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB` can still replace it, and nobody outside PERC has reviewed it. The deployed build targets instruction-set version 3 (`scripts/build-perc-farm-sbf.sh`), because mainnet refuses new programs of the oldest version; the 102,664-byte figure in older notes is the version-0 test build of the same source. Before the deploy the version-3 bytes passed `scripts/replay-perc-farm.py` and the 35 checks of `scripts/perc-farm/rehearse.ts`, which drives the program with the site's own transaction builders and compares every balance with the model. Those are tests, not proofs about the compiled program. The source declares no program ID and works at any address. Its only asset is the
classic SPL PERC mint `2egvfkeDNvEShcRkRCyWitcm7eR5pRxJaarHyyXRperc`, with six
decimals and no freeze authority. Every token amount below is a count of base units.
One PERC equals 1,000,000 units. The program never calls Percolator, a keeper or a price feed.

Any sponsor can fund a new round. The program transfers the full reward budget into the
round's escrow during initialization. The sponsor fixes two absolute Solana slots, both
in the future. Participants deposit before the first slot and can leave in full at any
time. There is no fee, auto-compounding, withdrawal deadline or promise of a dollar return.

## Settlement

Before the start, an exit returns the entire deposit and removes it from the total.
Re-enrollment is possible before that cutoff. At and after the start no one may join,
and the total used for reward allocation never shrinks. Each position exits once.

```text
allocation = floor(budget × stake / enrolledTotal)
elapsed    = clamp(currentSlot − start, 0, end − start)
reward     = floor(allocation × elapsed / (end − start))
payment    = stake + reward
```

Clock slots come from the sysvar. The two integer products use u128. The round rejects
entries that would make the original budget plus enrolled stake exceed u64. Principal
and reserve have separate counters backed by one round-specific token account. Only the
original sponsor may recover the leftover reserve, once, after the end and after all
participants exit. A dormant position can therefore delay the refund indefinitely.
A direct transfer to escrow creates no position. Any unsolicited tokens remain inaccessible.

## Instruction format

Data starts with one tag byte. Each following field is a little-endian u64.
Every instruction uses the same first six distinct accounts in this order.

1. Acting wallet, writable signer.
2. Actor-owned PERC token account, writable.
3. Farm PDA, writable.
4. Escrow PDA, writable classic SPL account with the farm PDA as authority.
5. PERC mint, read only.
6. Classic SPL Token program, read only.

| Action | Tag | Additional data, in order | Accounts after the common six |
| --- | --- | --- | --- |
| Initialize as sponsor | 0 | id, budget, start, end | System program, read only |
| Join as participant | 1 | stake | Position PDA, writable, then System program, read only |
| Exit as participant | 2 | None | Position PDA, writable |
| Reclaim as sponsor | 3 | None | None |

Canonical PDA seeds below omit the bump, derived by `find_program_address`.
The client in [perc-farm-tx.ts](../../src/lib/perc-farm-tx.ts) builds unsigned instructions.

| PDA | Seeds | Data layout, in order |
| --- | --- | --- |
| Farm | `"farm", sponsor, id_le` | 97 bytes. `PERCFARM`, sponsor, id, budget, start, end, denominator, outstanding principal, reserve, closed byte (0 or 1) |
| Escrow | `"escrow", farm` | Standard 165-byte SPL token account |
| Position | `"position", farm, owner` | 80 bytes. `PERCPOS1`, farm, owner, stake |

Public keys use their 32 raw bytes. All three text prefixes in the seed column use ASCII.
Wallet signers pay the applicable account rent. Position rent returns to the signing
participant at exit. The farm and escrow remain allocated after closure, so the sponsor
cannot reuse the ID and their creation rent stays locked.

## Local checks

```sh
cargo fmt --check
cargo build --locked
cargo test --locked
printf '101 1 4 10 8 14\n101 3 4 10 8 30\n' | cargo run --quiet --locked --example vectors
```

The vector runner reads budget, stake, total, start, duration and exit slot. The sample
returns 12 and 75, matching the [Lean example](../perc-farm/README.md).

The host tests check the PDA vectors shared with TypeScript, byte formats, boundary
arithmetic, 21,952 two-staker scenarios and a round through all four instruction handlers.
The native harness uses synthetic signer flags and slots, preallocated buffers and mock
token account initialization. It checks the transfer authority seeds and executes the
SPL Token transfer processor on those buffers. It does not exercise validator memory
layout, rent, system account allocation, signature verification or transaction rollback.

The Lean proofs apply to the accounting model. The Rust implementation, account layout,
Solana runtime and token transfers remain outside the proofs. Before any production use,
independently verify the deployed mint and build, exercise real runtime lifecycles, obtain
an outside review and check loader authority separately. The source defines no administrative
instruction. Only a deployment check can establish whether a loader could replace the code.

The separate [LiteSVM replay](../../docs/perc-farms.md#compile-and-replay-locally) uses
the stripped Solana executable with simulated accounts, disposable signers and actual
system and token program calls. Run it alongside the host tests when changing the ABI.
