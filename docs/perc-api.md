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
| `/markets/{market}/pool-history` | The pool's balance as read from Solana about once an hour, newest first. `limit`, `before`. A change is not a yield |
| `/stats` | Whole-record totals per margin coin (markets, orders, liquidations, distinct wallets, recorded volume), the same record split between the project's own test wallets and all other wallets (`flows`), trader and pool deposits and withdrawals, fees claimed, and the liquidation runner's last finished check |
| `/stream` | Confirmed orders and liquidations as they are saved, as server-sent events. `market`, `after` |
| `/burns` | Total PERC burned and the newest 20 confirmed burns |
| `/programs` | The three engine programs read from Solana now: bytes, SHA-256, upgrade key, and whether they match the published fingerprints. A match is not a source build |
| `/proofs` | The proof registry: claims by kind of evidence (`kind=bytecode`, `lean`, `tested`, `assumption`, `research`) and what has not been proved |
| `/research` | Open research problems and disclosure instructions, with the prizes of the bug bounty |
| `/status` | Measurements taken when asked: database and Solana reachability, liquidation runner checks, price-feed ages, recorded failed checks. No uptime percentage |
| `/transactions/{signature}` | Whether Solana confirmed a transaction, whether it failed, and the PERC market events saved from it |
| `/openapi.json` | OpenAPI 3.1 description |

## Live trades

`/stream` answers with `text/event-stream`. It sends `ready` once, then one `trade` event per confirmed order or liquidation (the shape of `/markets/{market}/trades` plus `market`), each with its record id as the event id, and `end` after four minutes. Reconnect with `?after=<last id>` or the `Last-Event-ID` header and nothing is skipped or repeated; the browser's `EventSource` does this itself. Without `after` the stream starts from now.

```js
const live = new EventSource("https://solanapercolator.com/api/public/v1/stream");
live.addEventListener("trade", (e) => console.log(JSON.parse(e.data)));
```

A trade appears once Solana has confirmed it and the site has saved it, so it can trail the chain by seconds. The stream is a convenience over the same records as the trade list, not a faster or separate source. It is not a WebSocket and takes no messages.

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

See [TypeScript HTTP SDK 0.2.0](perc-sdk.md). It is source-distributed, not an npm release. All reads preserve the envelope and null fields; requests omit credentials and have cancellation/timeouts. Pagination is bounded and an incomplete export throws rather than silently succeeding.

`tradable` means a verified pool is listed, not a guarantee that its oracle is fresh or a particular order will fill. Position data is a snapshot at `snapshotAt`, which can predate response `readAt`. Offset lists may shift when new records arrive. There is no v1 WebSocket endpoint, published server quota or service guarantee. The five-second polling guidance is not an enforced rate limiter.

## Cash flows, pool results and fee income

Deposits (engine op 6), withdrawals (op 7) and fee claims (op 21) are read from each market's exchange account,
one confirmed transaction at a time, and saved with the amount of the token transfer the engine made.

- `/pools` adds `ownerDeposited`, `ownerWithdrawn`, `resultSinceLaunch` and `feesUnclaimed` to each pool.
  `resultSinceLaunch` is the balance minus the owner's net deposits: the pool's trading result (spread and traders'
  losses minus traders' gains). It covers no fixed period and is not a yield. `feesUnclaimed` is read from the
  market account: trade fees the engine holds for `feeRecipient`.
- A shared vault's money comes from its depositors, so its pool has no result: `ownerDeposited`, `ownerWithdrawn` and
  `resultSinceLaunch` are `null` and `resultNote` says "Not counted for a shared vault".
- `/stats` adds `flows`, one row per margin coin: `projectTests` and `otherWallets` (orders, distinct wallets,
  volume), `traderDeposits`, `traderWithdrawals`, `poolDeposits`, `poolWithdrawals` and `feesClaimed`.
- Fee income is `feesClaimed` (confirmed payouts) plus `feesUnclaimed`. It is never derived from a fee rate.
- A cash figure is `null` until that history has been read to its end with every amount; `cashComplete` says so.
- `projectTests` are the wallets in the published test receipts (`PERC_PROJECT_WALLETS`). `otherWallets` are
  every wallet not in that list, which says nothing about who owns them.

## AI agents

The same data is offered to MCP clients at `https://solanapercolator.com/mcp`: see [MCP server](perc-mcp.md).
