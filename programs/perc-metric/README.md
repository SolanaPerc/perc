# perc-metric

An oracle module for Percolator markets on numbers that are not coin prices: how many accounts hold a coin, how much
was traded, how traders are doing. On Solana mainnet since 28 Dec 2026 at `2eeNrUqBaZGMcLQDLDsW9iiNChxEB729XTV9nswtuj7z` (77,560 bytes, SHA-256 `e17bfcac88745fcc727c2ff7ef5d94abb2bf305270e3e513a6675d64cb330881`, read back equal, deploy transaction `4uCLzPu9NtXHwDGfW6izBvGcUkfqoX6sNpi8G6n9tEagbyohpLBmaaaP12rMwhsBgtSeXxpfN2ahSErV89AakSt8`), replaceable by PERC's deploy wallet and without outside review. **In use since 29 Dec 2026:** three feeds are open (holders, 24-hour volume, trader result), each pricing one market PERC launched with a pool of one USDC; receipts in `scripts/perc-metric/open-receipts.json`, including a real round trip on the holders market. The volume metric is version 2 (a floor of 100 and a 10% step): version 1 could not have moved from a small value.

The Percolator engine can price a market from a "Custom FEED" account: 32 bytes holding a price (USD, six decimals),
a confidence and the slot it was published in. The engine pins the account and its owner program when the market is
created and refuses a price older than the market's limit. This program owns such accounts.

A metric is computed off the chain, so no program can check the number itself. What this one fixes for every feed,
for good:

| | |
| --- | --- |
| What is measured | A feed's two addresses derive from the hash of its terms: the SHA-256 of its public definition text, the price of one unit, the largest move of one post, the least wait between two moves. The same address always has the same terms. Nobody can open a feed under another's address with looser terms, and terms never change. |
| How fast it moves | A post that changes the price may move it by at most the feed's step (never more than 25%), and not sooner than the feed's wait after the last move. A wrong or stolen post is one step. Posting the same price again only renews its slot, so every order can carry a fresh post. |
| What it was computed from | Every post carries the SHA-256 of the data snapshot the poster used. The poster publishes the snapshot; anybody can hash it and recompute the number. The program stores the hash; it cannot check the snapshot. |

| Instruction | Who | What |
| --- | --- | --- |
| `0` Open | anyone, pays the rent | creates a feed and its terms account at the addresses the terms give |
| `1` Post | only `POSTER` | writes a value and the hash of its snapshot; the slot is always the current one |

There is no admin, no close and no way to change the poster or a feed's terms.

## Trust

One fixed key decides every number, inside each feed's limits. PERC's site derives that key from its sealed seed; it
is a different key from the one that posts coin prices. This is not a decentralised oracle and must never be
described as one. The limits bound how wrong a number can become per post; they do not make it right.

## The three metrics

Their terms and definition texts are in `src/lib/perc-metric.ts` (`PERC_METRICS`): PERC holders, PERC 24-hour
volume, PERC trader result. `bun scripts/perc-metric/collect.ts` computes all three now from the data their
definitions name and prints each snapshot's hash; it posts nothing. A reading of 28 Dec 2026 is in
`docs/perc-metric-reading.json`.

## Status

- Build: `PLATFORM_TOOLS=<platform-tools v1.59> scripts/build-perc-metric-sbf.sh`. 28 Dec 2026: 77,560 bytes,
  sha256 `e17bfcac88745fcc727c2ff7ef5d94abb2bf305270e3e513a6675d64cb330881` (`build/perc_metric.so`).
- Unit tests: `cargo test --lib` (2). Compiled bytes in LiteSVM: `runner/` (4 stories in `feeds.rs`; the two that need the
  poster's signature read its seed from `PERC_METRIC_POSTER_SEED` and say so when it is missing).
- Private copy of Solana with the unchanged mainnet engine
  (`programs/pumpfolio-perps/trading/rehearse-metric.ts`, result in `rehearse-metric-result.json`): a market
  launched on the holders feed, orders each carrying a renewing post, a 2% move after the wait, the market's price
  following it, the position closed, an order on an expired price refused, withdrawal; a second open, looser terms
  at the same addresses, a stranger's post, a move inside the wait and a move past the step were refused.
- Mainnet: deployed and in use, as stated at the top. Not independently reviewed.
- Lean model and theorems: `programs/perc-oracle`. The model is compared with this source (`tests/lean_step.rs`) and with the built bytes (`runner/tests/lean_model.rs`) on generated inputs. The program is not formally verified; what is guaranteed, assumed and unproven is in `docs/perc-oracle-trust.md`.
