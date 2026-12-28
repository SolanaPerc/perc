# PERC TypeScript HTTP SDK

Version 0.2.0 targets `/api/public/v1`. The dependency-free HTTP client is `src/lib/perc-sdk.ts` in the public source export. It is not an npm-published package. Copy that module and its type dependencies from the repository, or use the HTTP API directly. It works in modern browsers and runtimes with Fetch, AbortController and BigInt. It never imports a signer or places orders. Public clients omit credentials by default.

```ts
import { PercClient, PercApiError, percDecimalUnits } from "./src/lib/perc-sdk";

const perc = new PercClient();
const response = await perc.markets({ coin: "PERC", limit: 10 });
console.log(response.meta.readAt, response.meta.chainRead);
for (const market of response.data) {
  // A listed pool is not a guarantee that an order can execute now.
  console.log(market.ticker, market.priceFeed?.state, market.engine?.status);
}
const pools = await perc.pools({ coin: "PERC" });
for (const pool of pools.data) {
  if (pool.balance !== null) console.log(percDecimalUnits(pool.balance));
}
```

## Methods

`index`, `markets`, `market`, `pools`, `coins`, `trades`, `prices`, `positions`, `poolHistory`, `stats`, `burns` preserve the API's `{ data, meta }` envelope. All requests are GET with credentials omitted by default. In-site clients may select `credentials: "same-origin"` to retain a same-origin host session; cross-origin credentials are never enabled. Address-taking methods reject malformed addresses before requesting anything. Response types describe v1; runtime validation checks the envelope, not every nested field.

Amounts remain exact six-decimal strings. `percDecimalUnits` converts them to BigInt micro-units without floating-point rounding. Never add PERC balances to USDC balances; USD feed prices are not PERC collateral values. `null` stays null. Position snapshots have their own `snapshotAt`, independent of response `readAt`.

## Cancellation and errors

```ts
const controller = new AbortController();
try {
  await perc.pools({}, { signal: controller.signal });
} catch (error) {
  if (error instanceof PercApiError) {
    console.error(error.status, error.code, error.message, error.retryAfter);
  } else {
    // Network failures and cancellation remain native Fetch errors.
    throw error;
  }
}
```

Requests time out after 15 seconds; set `timeoutMs` up to 120000 in the constructor. There are no automatic retries. `PercApiError` retains HTTP status, API code and any Retry-After header; it also describes malformed JSON/envelopes and incomplete pagination. A 429 handler does not imply the service currently enforces a quota. No server rate limiter is added by this SDK. Poll no faster than five seconds and choose your own explicit retry policy.

## Pagination

```ts
for await (const page of perc.marketPages({ limit: 50 }, { maxPages: 20 })) {
  // Write each page incrementally; do not accumulate an unbounded history.
  console.log(page.meta.offset, page.data);
}
const first = await perc.markets({ limit: 1 });
const market = first.data[0];
if (market) {
  for await (const page of perc.tradePages(market.market, { limit: 50 }, { maxPages: 20 })) {
    console.log(page.meta.nextBefore, page.data);
  }
  const prices = await perc.prices(market.market, { limit: 500 });
  // Fetch the next price page explicitly using meta.nextBefore, until null.
  console.log(prices);
}
```

Market pagination advances by the number actually returned, not the requested page size. Trade cursors must move backwards. Reaching the page cap throws; it never labels a partial export complete. Offset lists are not immutable snapshots: new launches can shift pages. Retain addresses/ids and deduplicate when collecting during active changes. Prices and trades have saved histories, not guaranteed gap-free coverage. There is no v1 WebSocket endpoint.

## Live trades

`streamUrl({ market?, after? })` returns the address of the server-sent event stream and opens nothing itself; pass it to `EventSource` or any SSE reader. See the API guide for the events.

## Versioning

SDK versions are separate from API versions. Breaking HTTP changes require a new API path; do not silently point a v1 client at v2. Configure `baseUrl` for a local preview (`http://localhost:8080/api/public/v1`), and inject `fetch` for tests. No secret is required.