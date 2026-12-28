# perc-feed

Price accounts for PERC markets on coins that have no oracle on Solana (pump.fun-type coins).

The Percolator engine can price a market from a "Custom FEED" account: 32 bytes holding a price (USD, six decimals),
a confidence and the slot it was published in. The engine pins the account and its owner program when the market is
created and refuses a price older than the market's limit.

This program owns one such account per coin, at the address derived from `["feed", coin mint]`.

| Instruction | Who | What |
| --- | --- | --- |
| `0` Open | anyone, pays the rent | creates the coin's price account, price empty |
| `1` Post | only `POSTER` | writes price and confidence; the slot is always the current one |

There is no admin, no close and no way to change the poster.

## Trust

Whoever holds the poster key decides the price every market on these accounts trades at. PERC's site holds that key
(derived from its sealed seed). This is not a decentralised oracle and must never be described as one.

## Status

- Build: `cargo-build-sbf 4.3.0 --tools-version v1.57 --arch v3`. 27 Dec 2026: 67,432 bytes,
  sha256 `1c8e2864e8392515a980c9983b3e0dc90878017aea2bd2ecb8b2fe112f843d6f` (`build/perc_feed.so`).
- Rehearsed 27 Dec 2026 on a private copy of Solana with the unchanged mainnet engine
  (`programs/pumpfolio-perps/trading/rehearse-meme.ts`): a market launched on a price account, long and short orders
  each carrying their own price post, closes in profit after the price moved, withdrawal; a second open, a stranger's
  post and an order on an expired price were refused. After a jump the market's own price follows by one step per
  slot (five updates for a 4.8% jump at 5x), and orders wait until it has.
- **Mainnet:** program `83RJbxVc5AViAdedES6B3njfScLHN9WJzHZeBQLYiYMh`, deployed 27 Dec 2026 in transaction `4FMRLL4KydgV5cq9ZxjkTVU6Yr2YMrLSHhD1k4yPj9Ktu2EYyN4Aisodu8uQBrXBD2xyVYagPnLuVDTFZW4dtA2k` (slot 486750812). Deployment spent 0.174865175 SOL. The program was dumped and matched the build byte for byte; authority is none. Not independently reviewed.
