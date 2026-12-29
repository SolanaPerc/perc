# The price programs: what is guaranteed, assumed and unproven

PERC runs two small Solana programs of its own that write the price a Percolator market trades at:

| Program | Prices | Address | Can it be replaced |
| --- | --- | --- | --- |
| `perc-metric` | Numbers that are not coin prices: PERC holders, 24-hour volume, trader result | `2eeNrUqBaZGMcLQDLDsW9iiNChxEB729XTV9nswtuj7z` | Yes, by PERC's deploy wallet |
| `perc-feed` | Coins without a Pyth feed | `83RJbxVc5AViAdedES6B3njfScLHN9WJzHZeBQLYiYMh` | No |

**One key PERC's server holds writes every price in both. These feeds are not decentralised and not trustless.**
The engine (Anatoly Yakovenko's Percolator, deployed unchanged) only reads the 32-byte account.

The deployed Rust programs are **not formally verified**. What exists is: a Lean 4 model of each program's rules,
theorems about that model, and tests that compare the model with the Rust source and with the deployed program
files on generated inputs. `docs/perc-proof-coverage.md` lists every statement with its label.

## What `perc-metric` guarantees (in the model)

For a post the program accepts, after a feed's first post:

- the price is above zero and at most 1,000,000 dollars, and equals `value × unit` (`post_price_in_bounds`);
- only the fixed poster address, as a signer, can post (`post_requires_poster`);
- a changed price is within `max(floor(last × max_move_bps / 10000), 1)` millionths of a dollar of the last one,
  and never more than a quarter of it or one millionth (`post_move_within_step`, `post_move_within_quarter`);
- a changed price comes no sooner than `min_slots` after the last change (`post_wait_respected`,
  `moves_are_spaced`);
- the feed's name, definition hash, unit, step and wait never change (`post_keeps_terms`);
- nothing wraps a 64-bit or 128-bit word (`post_arithmetic_fits`, `post_keeps_valid`);
- a refused post changes nothing (`rejected_keeps_state`, with Solana's atomicity assumed).

### The exceptions, stated on purpose

- **The first post of a feed is free** of both the step and the wait (`first_post_is_free`).
- **A post of the unchanged price is always allowed**, at any slot (`refresh_always_accepted`). It renews the slot
  the engine reads and keeps the slot of the last move (`refresh_keeps_move_slot`). Orders rely on this: the engine
  refuses an old price, so each order carries a fresh post.
- **Every accepted post replaces the stored snapshot hash**, a refresh included (`refresh_may_replace_evidence`).
  The program does not tie the hash to the post that moved the price. PERC's posting code repeats the moving
  reading's hash on a refresh; the program does not require that.

### What it cannot guarantee

- That a number is right. No program can check how many accounts hold a coin.
- That a feed's address fixes its terms, as a theorem: that rests on SHA-256 and Solana's derived addresses, which
  the Lean model does not contain. It is tested in a local virtual machine only.
- That a feed keeps moving. A wait may be set as long as the largest 64-bit number, and with a unit above one a value
  whose step is worth less than one unit cannot move with PERC's posting code (`nextValue_stuck`): for the terms in
  use, any value below 50.

## What `perc-feed` guarantees (in the model)

Price above zero and at most 1,000,000 dollars, confidence no larger than the price, the clock's slot, poster only
(`feed_price_in_bounds`, `feed_requires_poster`). **Nothing else.** There is no step and no wait: the poster can
set any price in range in one instruction (`feed_has_no_movement_limit`).

## The three numbers

All amounts are integers. USDC and prices carry six decimals. `floor` rounds towards minus infinity.

| Number | Formula | Price of one unit | Step, wait |
| --- | --- | --- | --- |
| PERC holders | `count(token accounts of the PERC mint with amount > 0)` | $0.01 | 2%, 150 slots |
| PERC 24h volume | `100 + floor( Σ floor(qty × price / 10^6) / 10^6 )` over buys and sells of the last 24 hours on PERC's USDC markets | $0.01 | 10%, 150 slots |
| PERC trader result | `max(1, 100000 + floor( (Σ max(balance,0) + Σ max(withdrawal,0) − Σ max(deposit,0)) / 10^6 ))` over trader accounts of PERC's USDC markets, pools excluded | $0.01 | 2%, 150 slots |

The exact public wording of each definition is in `src/lib/perc-metric.ts` (`PERC_METRICS`); its SHA-256 is part
of the feed's address. The arithmetic is modelled in `programs/perc-oracle/PercOracle/Formulas.lean`: the volume
number is never below 100 and does not depend on the order of fills; the trader-result number is never below 1,
is the exact floor above that, and is pinned at 1 once traders are down 99,999 dollars or more.

### Where the inputs come from

| Number | Input | Source | Trust |
| --- | --- | --- | --- |
| Holders | Every token account of the mint | One RPC provider's paged `getTokenAccounts` answer (Helius) | The provider's answer is taken as given. The snapshot lists two counts, not the accounts. |
| Volume | Each fill's quantity and price | PERC's database table of saved market events, each read from a confirmed Solana transaction of a listed market | Each fill carries its transaction signature and can be looked up. Nothing proves the list is complete. |
| Trader result | Each deposit and withdrawal; each trader account's free balance | The same database for movements; the engine's accounts on Solana, read at `finalized`, for balances | Movements as above. Balances can be read again by anyone, but only as they are now. |
| All | The slot and time of the reading | Solana RPC, the server's clock | Taken as given. |

### Missing, stale or incomplete data

- **A read fails or is cut short:** the reading is abandoned. Nothing is computed from part of the data: the holder
  list refuses past 500 pages or when it comes back empty, the saved records refuse past 40 pages of 1,000 rows.
- **A reading cannot be saved with its full text:** it is not posted. A posted hash always has its published text.
- **No new reading:** the newest saved reading is reused for five minutes. After that a new one is computed when
  someone needs a post. If none can be computed, no post is built and an order on that market is not sent.
- **Nobody trades:** nobody posts. The price on Solana stays where it is and its slot grows old; the engine then
  refuses it, and the next order's post renews or moves it. A number can therefore lag the real figure: on
  29 Dec 2026 the holders feed held 986 while the newest reading was 909.
- **The real figure is far away:** the feed moves one step per wait towards it, so it takes many posts.

## Check a number yourself

Readings are public: `GET /api/public/v1/metric-readings?metric=holders|volume|profit`, or by the hash a feed
stores, `?evidence=<sha256>`. Each row is the exact text whose SHA-256 the post carried.

```sh
# The arithmetic and the hash of a saved example (no network):
node scripts/perc-metric/recompute.mjs docs/perc-metric-examples/volume-on-solana.json

# The same, compared with the feed on Solana:
node scripts/perc-metric/recompute.mjs docs/perc-metric-examples/volume-on-solana.json --rpc <a Solana RPC address>

# The newest reading from the site, and a fresh count of holders:
node scripts/perc-metric/recompute.mjs --latest holders --site https://solanapercolator.com --rpc <rpc> --recount
```

The tool shares no code with the site. It exits 0 when everything it checked agrees, 1 on a disagreement and 2
when something could not be read. Agreement shows that the posted hash belongs to a published reading and that
the reading's arithmetic is right. It does not show the reading's inputs are complete or true.

`docs/perc-metric-examples/` holds six real readings of 29 Dec 2026: the newest of each number at the time, and the
three whose hashes the feeds held on Solana that day. They contain only public addresses and transaction
signatures.

## Assumptions

1. One key PERC's server holds posts honestly. The limits bound how wrong a number can become per post; they do
   not make it right.
2. The inputs of a reading are complete and true.
3. Solana verifies signatures, discards the writes of a failed instruction and supplies the real slot.
4. SHA-256 and derived addresses bind a feed's address to its terms.
5. The number-feed program is not replaced by PERC's deploy wallet.
6. The engine reads the account as its source says.
7. The Lean 4 kernel is sound (theorems use at most `propext`, `Classical.choice`, `Quot.sound`).

## Needs an independent audit

Listed at the end of `docs/perc-proof-coverage.md`. None has been done.
