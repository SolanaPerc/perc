# PERC public API

A free, read-only HTTP API over PERC's public data. No key and no sign-up. It never places an order, grants access or moves money.

Base URL: `https://solanapercolator.com/api/public/v1`

Interactive docs: `/developers` on the site. Machine-readable description: `/api/public/v1/openapi.json`.

## Endpoints

| Path | What it returns |
| --- | --- |
| `/` | Network, engine program addresses, margin coins, endpoint list |
| `/markets` | Confirmed markets with engine settings, price, feed status and 24-hour trading. Filters: `q`, `coin`, `tradable=true`, `sort`, `limit`, `offset` |
| `/markets/{market}` | One market |
| `/markets/{market}/trades` | Confirmed orders and liquidations, newest first. `limit`, `before` |
| `/markets/{market}/prices` | Feed price saved about once a minute, newest first. `limit`, `before` |
| `/markets/{market}/positions` | Last saved reading of open positions, the pool's position and open interest |
| `/pools` | Verified pools with balances read from Solana. Filters: `coin`, `limit`, `offset` |
| `/coins` | Coins launched from PERC and confirmed on Solana. Filters: `q`, `venue`, `limit`, `offset` |
| `/burns` | Total PERC burned and the newest 20 confirmed burns |
| `/openapi.json` | OpenAPI 3.1 description |

## Conventions

- Every answer is `{ "data": …, "meta": … }`; `meta.readAt` is the read time.
- Amounts are exact decimal text with six places, never floats. Prices are US dollars per whole unit, sizes are whole units of the traded coin, pool and margin amounts are in the market's own coin.
- A field Solana did not answer is `null`, and `meta.chainRead` is `false`. Nothing is estimated.
- Lists page with `limit` (max 100) and `offset`. Trades and prices page with `before`, using the previous `meta.nextBefore`.
- Errors are `{ "error": { "code", "message" } }` with 400, 404, 405 or 502.
- Any origin may call it. Answers may be reused for five seconds; poll no faster than that.
- A pool's `yield.apy` is always `null`: there is no verified return history.
- A trade's `marketPrice` is the market price the order was sent at, not its exact fill.

## Example

```sh
curl "https://solanapercolator.com/api/public/v1/markets?tradable=true&coin=PERC"
```

## Not in the API

Liquidity access requests, contact details, keys and site settings are never returned, and there is no write endpoint. Trading is signed in the trader's own wallet with the public transaction builders in `src/lib`.

## Code

`src/lib/perc-api.ts` holds the endpoint list, the query rules and the answer shapes; `src/test/perc-api.test.ts` checks them.

## TypeScript client and reliability

See [TypeScript HTTP SDK 0.1.0](perc-sdk.md). It is source-distributed, not an npm release. All reads preserve the envelope and null fields; requests omit credentials and have cancellation/timeouts. Pagination is bounded and an incomplete export throws rather than silently succeeding.

`tradable` means a verified pool is listed, not a guarantee that its oracle is fresh or a particular order will fill. Position data is a snapshot at `snapshotAt`, which can predate response `readAt`. Offset lists may shift when new records arrive. There is no v1 WebSocket endpoint, published server quota or service guarantee. The five-second polling guidance is not an enforced rate limiter.
