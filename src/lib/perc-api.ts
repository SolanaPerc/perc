/**
 * PERC's public, read-only API (`/api/public/v1`): its endpoint list, the rules for reading a caller's query, and the
 * shapes it answers with. Pure: no network. The docs page and the OpenAPI file are built from `PERC_API_ENDPOINTS`, so
 * they cannot describe an endpoint that does not exist. Nothing here writes, signs or names a private table.
 */
import { percMetricByFeed } from "./perc-metric";
import { PERC_MARGINS, percMargin, percMarginName } from "./perp-network";
import type { PercFeedState } from "./perc-discover";
import { percPoolResult } from "./perc-analytics";
import { percPoolOwnership } from "./perc-pool-owner";
import { percMarketStalePriceRisk } from "./perp-launch";

export const PERC_API_VERSION = "v1";
export const PERC_API_BASE = "/api/public/v1";
export const PERC_API_PAGE = { size: 50, max: 100, pricesMax: 500 } as const;
/** How long a caller may reuse an answer, in seconds. Chain readings change with every block, so this stays short. */
export const PERC_API_CACHE_SECONDS = 5;
/** The trade stream: how long one connection lives, how often it looks for new rows, and how many it sends per look. */
export const PERC_API_STREAM = { lifeMs: 240_000, pollMs: 4_000, retryMs: 3_000, batch: 100 } as const;
/** One server-sent event. The data is JSON on a single line, so a value can never break out into another event. */
export function percApiStreamEvent(id: number | null, event: "ready" | "trade" | "end", data: unknown): string {
  return `${id === null ? "" : `id: ${id}\n`}event: ${event}\ndata: ${JSON.stringify(data).replace(/[\r\n\u2028\u2029]/g, " ")}\n\n`;
}

const UNIT = 1_000_000n;
/** A 6-decimal on-chain amount as exact decimal text ("1234.500000"), or null when there is none. Never a float. */
export function percApiAmount(v: bigint | string | number | null | undefined): string | null {
  if (v === null || v === undefined) return null;
  let n: bigint;
  try { n = typeof v === "bigint" ? v : BigInt(String(v).split(".")[0] ?? ""); } catch { return null; }
  const neg = n < 0n, a = neg ? -n : n;
  return `${neg ? "-" : ""}${a / UNIT}.${(a % UNIT).toString().padStart(6, "0")}`;
}
/** True for text shaped like a Solana address. A wrong shape is a missing record, never a database question. */
export const percApiAddress = (text: string): boolean => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text);
/** The caller's page: `limit` between 1 and `max`, `offset` zero or more. Anything unreadable falls back to the default. */
export function percApiPage(q: URLSearchParams, max: number = PERC_API_PAGE.max): { limit: number; offset: number } {
  const int = (name: string) => { const t = q.get(name) ?? ""; return /^\d{1,9}$/.test(t) ? Number(t) : null; };
  const limit = int("limit"), offset = int("offset");
  return { limit: limit === null || limit < 1 ? Math.min(PERC_API_PAGE.size, max) : Math.min(limit, max), offset: offset ?? 0 };
}
/** The `before` cursor: the id of the last row the caller already has, or null. */
export function percApiCursor(q: URLSearchParams): number | null {
  const t = q.get("before") ?? "";
  return /^\d{1,15}$/.test(t) && Number(t) > 0 ? Number(t) : null;
}
/** Search text reduced to letters, digits and hyphens (at most 44), so it can never carry filter syntax. */
export const percApiText = (text: string | null): string => (text ?? "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 44);
/** The margin coin a caller asked for, by name ("USDC", "PERC") or mint. `null` when it is not one PERC offers; `""` when none was asked. */
export function percApiCoin(text: string | null): string | null {
  const t = (text ?? "").trim();
  if (!t) return "";
  return PERC_MARGINS.find((m) => m.name.toLowerCase() === t.toLowerCase() || m.coin === t)?.coin ?? null;
}

export type PercApiRow = { market: string; dex: string; coin: string; launcher: string; name: string; symbol: string; signature: string; confirmed_at: string; fee_destination: string; underlying: string | null; adapter_cfg: string | null; amm_ctx: string | null; lp_portfolio: string | null; feed: string | null };
export type PercApiEngine = { status: string; price: bigint; imBps: bigint; mmBps: bigint; feeBps: bigint; stepBps: bigint; insurance: bigint; oiLong: bigint; oiShort: bigint };
export type PercApiFeed = { state: PercFeedState; age: number | null; limit: number; slots: boolean };
export type PercApiPoolRead = { capital: bigint; lockedMargin: bigint; long: boolean | null; size: bigint };
/** What Solana answered for one market. A part that was not read is null and is passed on as null, never filled in. */
/** `fees` is the market's unclaimed trade fees as the engine holds them. */
export type PercApiRead = { engine: PercApiEngine | null; pool: PercApiPoolRead | null; feed: PercApiFeed | null; fees?: bigint | null };
/** What the pool's owner put in and took out, from the saved record; `complete` only when every such move was read with its amount. */
export type PercApiPoolFlow = { deposited: bigint; withdrawn: bigint; complete: boolean };
export type PercApiRecent = { trades: number; volume: string; lastAt: string | null };

const hasPool = (r: PercApiRow) => !!(r.adapter_cfg && r.amm_ctx && r.lp_portfolio && r.feed);
const coinOf = (mint: string) => ({ mint, name: percMargin(mint) ? percMarginName(mint) : null, decimals: 6 });
const feedOf = (r: PercApiRow, f: PercApiFeed | null) => (!hasPool(r) ? null : {
  account: r.feed!, source: r.underlying ? "perc-price-account" as const : "pyth" as const,
  state: f ? (f.state === "live" ? "fresh" as const : f.state === "stale" ? "stale" as const : f.state === "onorder" ? "onorder" as const : "unread" as const) : "unread" as const,
  age: f?.age ?? null, ageUnit: r.underlying ? "slots" as const : "seconds" as const, maxAge: f?.limit ?? null,
});
/** One market as the API states it. `engine`, the feed's age and `recent24h` are null when they were not read. */
export function percApiMarket(r: PercApiRow, read: PercApiRead | null, recent: PercApiRecent | null | undefined, origin: string) {
  const e = read?.engine ?? null;
  return {
    market: r.market, exchange: r.dex, ticker: `${r.symbol}-PERP`, symbol: r.symbol, name: r.name,
    marginCoin: coinOf(r.coin), underlyingCoin: percMetricByFeed(r.underlying) ? null : r.underlying, launcher: r.launcher, launchSignature: r.signature, confirmedAt: r.confirmed_at,
    feeRecipient: r.fee_destination === "burn" ? "perc-burn-wallet" as const : "launcher" as const,
    tradable: hasPool(r),
    engine: e ? { status: e.status, price: percApiAmount(e.price), maxLeverage: e.imBps > 0n ? Number(10_000n / e.imBps) : null, maintenanceMarginBps: Number(e.mmBps), tradeFeeBps: Number(e.feeBps), priceStepBps: Number(e.stepBps), openInterestLong: percApiAmount(e.oiLong), openInterestShort: percApiAmount(e.oiShort), insurance: percApiAmount(e.insurance), stalePriceBand: percMarketStalePriceRisk({ price: String(e.price), stepBps: Number(e.stepBps) }) } : null,
    priceFeed: feedOf(r, read?.feed ?? null),
    pool: hasPool(r) ? { account: r.lp_portfolio!, rules: r.amm_ctx!, priceLink: r.adapter_cfg! } : null,
    recent24h: recent === null ? null : { trades: recent?.trades ?? 0, volume: percApiAmount(recent?.volume ?? "0"), lastTradeAt: recent?.lastAt ?? null },
    url: `${origin}/market/${r.market}`,
  };
}
/** A shared vault's money comes from its depositors, whose moves are not in the record of the launcher's own: a "result" would call deposits a profit. */
export const PERC_VAULT_RESULT_NOTE = "Not counted for a shared vault";
/** One pool as the API states it. There is no yield figure: PERC has no verified return history, so `apy` is always null. */
export function percApiPool(r: PercApiRow, read: PercApiRead | null, origin: string, flow: PercApiPoolFlow | null = null) {
  const p = read?.pool ?? null, e = read?.engine ?? null, fees = read?.fees ?? null;
  const own = percPoolOwnership({ market: r.market, launcher: r.launcher, pool: r.lp_portfolio ? { account: r.lp_portfolio } : null });
  const moves = own.kind === "vault" ? null : flow;
  const result = percPoolResult({ balance: p ? p.capital + p.lockedMargin : null, deposited: moves?.deposited ?? null, withdrawn: moves?.withdrawn ?? null, complete: !!moves?.complete });
  return {
    market: r.market, ticker: `${r.symbol}-PERP`, name: r.name, account: r.lp_portfolio!, currency: coinOf(r.coin),
    // Who owns the pool comes from the one ownership rule (listed vault record, else the launcher); never from a ticker.
    owner: own.kind === "unknown" ? null : own.owner, access: (own.kind === "vault" ? (own.open ? "shared-vault" : "shared-vault-closed") : own.kind === "launcher" ? "launcher-only" : "unconfirmed") as "launcher-only" | "shared-vault" | "shared-vault-closed" | "unconfirmed",
    vault: own.kind === "vault" ? own.vault : null,
    balance: p ? percApiAmount(p.capital + p.lockedMargin) : null, capital: p ? percApiAmount(p.capital) : null, lockedMargin: p ? percApiAmount(p.lockedMargin) : null,
    position: p ? (p.long === null ? null : { side: p.long ? "long" as const : "short" as const, size: percApiAmount(p.size) }) : null,
    yield: { apy: null, reason: "No verified return history. Trade fees go to feeRecipient, not automatically to the pool." },
    feesUnclaimed: fees === null ? null : percApiAmount(fees),
    ownerDeposited: moves?.complete ? percApiAmount(moves.deposited) : null, ownerWithdrawn: moves?.complete ? percApiAmount(moves.withdrawn) : null,
    resultSinceLaunch: result === null ? null : `${result < 0n ? "-" : ""}${percApiAmount(result < 0n ? -result : result)}`,
    resultNote: own.kind === "vault" ? PERC_VAULT_RESULT_NOTE : null,
    tradeFeeBps: e ? Number(e.feeBps) : null, feeRecipient: r.fee_destination === "burn" ? "perc-burn-wallet" as const : "launcher" as const,
    priceFeed: feedOf(r, read?.feed ?? null),
    url: `${origin}/market/${r.market}`,
  };
}
export type PercApiTradeRow = { id: number; signature: string; kind: string; wallet: string | null; account: string | null; qty: number | string | null; price: number | string | null; at: string };
/** A saved order or liquidation. `marketPrice` is the market price the order was sent at, not its exact fill. */
export function percApiTrade(t: PercApiTradeRow, explorer: (signature: string) => string) {
  const order = t.kind === "buy" || t.kind === "sell";
  return { id: t.id, type: order ? "order" as const : "liquidation" as const, side: order ? (t.kind as "buy" | "sell") : null, liquidatedSide: t.kind === "liq_long" ? "long" as const : t.kind === "liq_short" ? "short" as const : null,
    wallet: t.wallet, account: t.account, size: percApiAmount(t.qty), marketPrice: percApiAmount(t.price), at: t.at, signature: t.signature, explorer: explorer(t.signature) };
}

export type PercApiParam = { name: string; where: "path" | "query"; about: string };
export type PercApiEndpoint = { id: string; path: string; title: string; about: string; params: PercApiParam[]; /** A path a visitor can open as it is, when the endpoint needs no address. */ sample: string | null; /** Shown instead of a Run button when the endpoint cannot be run as a plain request. */ hint?: string; /** Answers with a server-sent event stream instead of JSON. */ events?: true };
const PAGE: PercApiParam[] = [{ name: "limit", where: "query", about: `Rows per page, 1 to ${PERC_API_PAGE.max}. Default ${PERC_API_PAGE.size}.` }, { name: "offset", where: "query", about: "Rows to skip. Default 0." }];
const MARKET: PercApiParam = { name: "market", where: "path", about: "The market's Solana address." };
const BEFORE: PercApiParam = { name: "before", where: "query", about: "Return rows older than this id. Pass the nextBefore of the previous answer." };
export const PERC_API_ENDPOINTS: readonly PercApiEndpoint[] = [
  { id: "index", path: "", title: "API index", about: "Network, engine program addresses, margin coins and the list of endpoints.", params: [], sample: "" },
  { id: "markets", path: "/markets", title: "List markets", about: "Markets confirmed on Solana, with the engine's current settings and price, feed status and 24-hour trading. Parts Solana did not answer are null.", params: [{ name: "q", where: "query", about: "Ticker or name contains this text, or an exact market or underlying-coin address." }, { name: "coin", where: "query", about: "Margin coin: USDC, PERC or its mint address." }, { name: "tradable", where: "query", about: "true to list only markets with a verified pool." }, { name: "sort", where: "query", about: "newest (default) or symbol." }, ...PAGE], sample: "/markets" },
  { id: "market", path: "/markets/{market}", title: "One market", about: "A single market by its address.", params: [MARKET], sample: null },
  { id: "trades", path: "/markets/{market}/trades", title: "Market trades", about: "Confirmed orders and liquidations of one market, newest first. Each is a successful Solana transaction; marketPrice is the price the order was sent at, not its exact fill.", params: [MARKET, { name: "limit", where: "query", about: `Rows, 1 to ${PERC_API_PAGE.max}. Default ${PERC_API_PAGE.size}.` }, BEFORE], sample: null },
  { id: "prices", path: "/markets/{market}/prices", title: "Market price history", about: "The market's feed price as saved about once a minute, newest first. A minute with no fresh price has no row.", params: [MARKET, { name: "limit", where: "query", about: `Rows, 1 to ${PERC_API_PAGE.pricesMax}. Default ${PERC_API_PAGE.size}.` }, BEFORE], sample: null },
  { id: "positions", path: "/markets/{market}/positions", title: "Open positions", about: "The last saved reading of a market's open positions (largest 50), its pool's position and open interest, with the time it was read.", params: [MARKET], sample: null },
  { id: "pools", path: "/pools", title: "List pools", about: "Verified market pools with balances read from Solana. The access field says whether a pool is the launcher's own account (launcher-only) or belongs to the experimental shared vault (shared-vault, with its vault address). A shared vault has no result, and no pool has a yield figure.", params: [{ name: "coin", where: "query", about: "Pool currency: USDC, PERC or its mint address." }, ...PAGE], sample: "/pools" },
  { id: "coins", path: "/coins", title: "List launched coins", about: "Coins launched from PERC and confirmed on Solana, newest first, with links to their details and picture.", params: [{ name: "q", where: "query", about: "Ticker or name contains this text, or an exact coin address." }, { name: "venue", where: "query", about: "pump or meteora." }, ...PAGE], sample: "/coins" },
  { id: "burns", path: "/burns", title: "PERC burns", about: "Confirmed PERC burns by the site's burn runners: the total and the newest 20 receipts.", params: [], sample: "/burns" },
  { id: "poolHistory", path: "/markets/{market}/pool-history", title: "Pool history", about: "A market pool's balance as read from Solana about once an hour, newest first. A change in balance is not a yield: it also holds the owner's deposits and withdrawals.", params: [MARKET, { name: "limit", where: "query", about: `Rows, 1 to ${PERC_API_PAGE.pricesMax}. Default ${PERC_API_PAGE.size}.` }, BEFORE], sample: null },
  { id: "stats", path: "/stats", title: "Totals", about: "Whole-record totals per margin coin (markets, orders, liquidations, distinct wallets, recorded volume), the same activity split between the project's own test wallets and all other wallets, deposits, withdrawals and fees claimed, and the liquidation runner's last finished check.", params: [], sample: "/stats" },
  { id: "stream", path: "/stream", title: "Live trades (stream)", about: `Confirmed orders and liquidations as they are saved, as server-sent events (event "trade", same shape as Market trades plus market). A connection ends after ${PERC_API_STREAM.lifeMs / 60_000} minutes with event "end"; reconnect with the last id and nothing is skipped. EventSource does this by itself.`, params: [{ name: "market", where: "query", about: "Only this market's trades. Leave out for every market." }, { name: "after", where: "query", about: "Send events with an id above this one. Leave out to start from now. The Last-Event-ID header does the same." }], sample: null, hint: "A stream stays open, so it has no Run button. Try: curl -N " + PERC_API_BASE + "/stream", events: true },
  { id: "programs", path: "/programs", title: "Engine program check", about: "The three engine programs read back from Solana now: bytes, SHA-256, upgrade key and whether they match the published fingerprints. A match is not a reproducible source build.", params: [], sample: "/programs" },
  { id: "proofs", path: "/proofs", title: "Proof registry", about: "PERC's claims sorted by the kind of evidence behind them (deployed bytes, Lean theorems, tested behaviour, assumptions, in development), each with links, assumptions and limits, plus what has not been proved.", params: [{ name: "kind", where: "query", about: "bytecode, lean, tested, assumption or research." }], sample: "/proofs" },
  { id: "metricReadings", path: "/metric-readings", title: "Readings behind the number markets", about: "The published readings of PERC holders, 24-hour volume and trader result: each with the full text it was computed from and that text's SHA-256, which a post carries on to Solana. One key PERC holds posts these numbers; a matching hash shows which reading was posted, not that it is true.", params: [{ name: "metric", where: "query", about: "holders, volume or profit." }, { name: "evidence", where: "query", about: "A SHA-256 in hex: the reading with that hash, such as the one a feed stores." }, { name: "limit", where: "query", about: "Rows, 1 to 50. Default 10." }], sample: "/metric-readings?limit=3" },
  { id: "research", path: "/research", title: "Open research problems", about: "Open questions for researchers and how to report a vulnerability, with the prizes of the bug bounty.", params: [], sample: "/research" },
  { id: "status", path: "/status", title: "Status", about: "Measurements taken when asked: database and Solana reachability, the liquidation runner's last check, each market's price-feed age, whether a number market takes opening orders, and the runner's failed checks of the last seven days. No uptime percentage.", params: [], sample: "/status" },
  { id: "deployment", path: "/deployment", title: "Deployment manifest", about: "Machine-readable record of every program PERC runs: address, code account, SHA-256, byte length, upgrade authority, the upstream revision and toolchain pins behind it, which rules the deployed programs enforce and which only the website applies, and the defects the deployed programs still carry. Static data; the live byte check is at /programs.", params: [], sample: "/deployment" },
  { id: "transaction", path: "/transactions/{signature}", title: "Check a transaction", about: "Whether Solana confirmed a transaction, whether it failed, and the PERC market events saved from it.", params: [{ name: "signature", where: "path", about: "The transaction signature." }], sample: null, hint: "Needs a transaction signature: take one from a market's trades." },
  { id: "openapi", path: "/openapi.json", title: "OpenAPI description", about: "This API as an OpenAPI 3.1 file, for code generators and API tools.", params: [], sample: "/openapi.json" },
];

/** The OpenAPI 3.1 description of the API, built from the endpoint list. */
export function percApiOpenapi(origin: string) {
  const amount = { type: ["string", "null"], pattern: "^-?[0-9]+\\.[0-9]{6}$", description: "Exact six-decimal text. Currency depends on the field; never combine USDC, PERC and underlying units." };
  const schemaOf: Record<string, unknown> = {
    markets: { type: "array", items: { $ref: "#/components/schemas/Market" } },
    market: { $ref: "#/components/schemas/Market" },
    pools: { type: "array", items: { $ref: "#/components/schemas/Pool" } },
    trades: { type: "array", items: { $ref: "#/components/schemas/Trade" } },
    prices: { type: "array", items: { $ref: "#/components/schemas/Price" } },
    positions: { type: ["object", "null"], properties: { snapshotAt: { type: "string", format: "date-time" }, positions: { type: "array", items: { type: "object" } }, openInterestLong: amount, openInterestShort: amount, insurance: amount, pool: { type: ["object", "null"] } } },
    coins: { type: "array", items: { $ref: "#/components/schemas/Coin" } },
    burns: { type: "object", properties: { totalBurned: amount, coin: { const: "PERC" }, burns: { type: "array", items: { type: "object", properties: { amount, at: { type: "string", format: "date-time" }, signature: { type: "string" }, explorer: { type: "string", format: "uri" } } } } } },
  };
  const paths: Record<string, unknown> = {};
  for (const e of PERC_API_ENDPOINTS) {
    paths[e.path || "/"] = { get: { operationId: e.id, summary: e.title, description: e.about,
      parameters: e.params.map((p) => ({ name: p.name, in: p.where, required: p.where === "path", description: p.about, schema: p.name === "limit" ? { type: "integer", minimum: 1, maximum: e.id === "prices" || e.id === "poolHistory" ? PERC_API_PAGE.pricesMax : PERC_API_PAGE.max, default: PERC_API_PAGE.size } : p.name === "offset" || p.name === "before" ? { type: "integer", minimum: p.name === "before" ? 1 : 0 } : { type: "string" } })),
      responses: { "200": { description: "The answer, as JSON. Null fields are unread, not zero.", content: e.events ? { "text/event-stream": { schema: { type: "string", description: "Server-sent events: ready, trade, end." } } } : { "application/json": { schema: e.id === "openapi" ? { type: "object", required: ["openapi", "paths"] } : { type: "object", required: ["data", "meta"], properties: { data: schemaOf[e.id] ?? { type: "object" }, meta: { $ref: "#/components/schemas/Meta" } } } } } }, "400": { $ref: "#/components/responses/Error" }, "404": { $ref: "#/components/responses/Error" }, "405": { $ref: "#/components/responses/Error" }, "502": { $ref: "#/components/responses/Error" } } } };
  }
  return {
    openapi: "3.1.0",
    info: { title: "PERC public API", version: PERC_API_VERSION, description: "Read-only data about PERC's perpetual markets, pools, trades, prices, launched coins and burns on Solana. No key needed. Amounts are exact decimal text with six decimals. Nothing here places an order or moves money." },
    servers: [{ url: `${origin}${PERC_API_BASE}` }],
    paths,
    components: {
      schemas: {
        Amount: amount,
        Meta: { type: "object", required: ["network", "readAt"], properties: { network: { type: "string" }, readAt: { type: "string", format: "date-time" }, chainRead: { type: "boolean" }, recentRead: { type: "boolean" }, total: { type: "integer", minimum: 0 }, limit: { type: "integer" }, offset: { type: "integer" }, nextBefore: { type: ["integer", "null"] } }, additionalProperties: true },
        Market: { type: "object", required: ["market", "ticker", "marginCoin", "tradable", "engine", "priceFeed"], properties: { market: { type: "string" }, ticker: { type: "string" }, name: { type: "string" }, launcher: { type: "string" }, marginCoin: { type: "object", properties: { mint: { type: "string" }, name: { type: ["string", "null"] }, decimals: { const: 6 } } }, tradable: { type: "boolean", description: "A verified pool is listed. Not a guarantee of feed freshness or immediate execution." }, engine: { type: ["object", "null"], properties: { price: amount, insurance: amount, openInterestLong: amount, openInterestShort: amount, maxLeverage: { type: ["number", "null"] } } }, priceFeed: { type: ["object", "null"], properties: { state: { enum: ["fresh", "stale", "unread", "onorder"] }, age: { type: ["number", "null"] }, ageUnit: { enum: ["seconds", "slots"] } } } } },
        Pool: { type: "object", required: ["market", "currency", "balance", "capital", "lockedMargin", "access", "yield"], properties: { market: { type: "string" }, currency: { type: "object" }, balance: amount, capital: amount, lockedMargin: amount, access: { enum: ["launcher-only", "shared-vault", "shared-vault-closed", "unconfirmed"] }, vault: { type: ["string", "null"] }, feesUnclaimed: amount, ownerDeposited: amount, ownerWithdrawn: amount, resultSinceLaunch: { type: ["string", "null"], description: "Balance minus the owner's net deposits, signed; null until every deposit and withdrawal was read, and always null for a shared vault. Not a yield." }, resultNote: { type: ["string", "null"], description: "Why resultSinceLaunch is not counted, when that is not a missing reading." }, yield: { type: "object", properties: { apy: { type: "null" }, reason: { type: "string" } } } } },
        Trade: { type: "object", required: ["id", "type", "signature", "marketPrice"], properties: { id: { type: "integer" }, type: { enum: ["order", "liquidation"] }, side: { type: ["string", "null"], enum: ["buy", "sell", null] }, size: amount, marketPrice: amount, signature: { type: "string" }, at: { type: "string", format: "date-time" } } },
        Price: { type: "object", required: ["id", "price", "at"], properties: { id: { type: "integer" }, price: amount, at: { type: "string", format: "date-time" } } },
        Coin: { type: "object", required: ["mint", "venue", "pairedWith"], properties: { mint: { type: "string" }, venue: { enum: ["pump.fun", "meteora"] }, pairedWith: { enum: ["SOL", "PERC"] }, confirmedAt: { type: "string", format: "date-time" }, image: { type: "string", format: "uri" }, launchSignature: { type: "string" } } },
      },
      responses: { Error: { description: "The request could not be answered.", content: { "application/json": { schema: { type: "object", required: ["error"], properties: { error: { type: "object", required: ["code", "message"], properties: { code: { type: "string" }, message: { type: "string" } } } } } } } } },
    },
  };
}
