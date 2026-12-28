/** Read-only HTTP client. No wallet, signing or server imports; credentials omitted by default. */
import type { percApiMarket, percApiPool, percApiTrade } from "./perc-api";

export const PERC_SDK_VERSION = "0.2.0";
export type PercMarket = ReturnType<typeof percApiMarket>;
export type PercPool = ReturnType<typeof percApiPool>;
export type PercTrade = ReturnType<typeof percApiTrade>;
export type PercPrice = { id: number; price: string | null; at: string };
export type PercCoin = { mint: string; symbol: string; name: string; description: string; venue: "meteora" | "pump.fun"; pairedWith: "PERC" | "SOL"; launcher: string; launchSignature: string; confirmedAt: string; url: string; metadata: string; image: string };
export type PercBurns = { totalBurned: string | null; coin: "PERC"; burns: { amount: string | null; at: string; signature: string; explorer: string }[] };
export type PercPositions = { snapshotAt: string; positions: { account: string | null; owner: string | null; side: string; size: string | null; deposited: string | null }[]; pool: { capital: string | null; position: { side: string; size: string | null } | null } | null; openInterestLong: string | null; openInterestShort: string | null; insurance: string | null };
export type PercPoolReading = { id: number; at: string; capital: string | null; lockedMargin: string | null; balance: string | null; position: { side: "long" | "short"; size: string | null } | null };
export type PercStats = { counts: { markets: number | null; coins: number | null; orderEvents: number | null; liquidationEvents: number | null }; currencies: { coin: string; name: string | null; markets: number; orders: number; liquidations: number; wallets: number; volume: string | null; firstAt: string | null; lastAt: string | null }[] | null; flows?: { coin: string; name: string | null; cashComplete: boolean; projectTests: { orders: number; wallets: number; volume: string | null }; otherWallets: { orders: number; wallets: number; volume: string | null; deposits: string | null; withdrawals: string | null }; traderDeposits: string | null; traderWithdrawals: string | null; poolDeposits: string | null; poolWithdrawals: string | null; feesClaimed: string | null }[] | null; keeper: { enabled: boolean | null; lastCheckAt: string | null; checks24h: number | null; failedChecks24h: number | null } };
export type PercMeta = { network: string; readAt: string; total?: number; offset?: number; limit?: number; nextBefore?: number | null; chainRead?: boolean; recentRead?: boolean; [key: string]: unknown };
export type PercResponse<T> = { data: T; meta: PercMeta };
export type PercPage = { limit?: number; offset?: number };
export type PercMarketsFilter = PercPage & { q?: string; coin?: string; tradable?: boolean; sort?: "newest" | "symbol" };
export type PercCoinsFilter = PercPage & { q?: string; venue?: "pump" | "meteora" };
export type PercCursor = { limit?: number; before?: number };
export type PercRequest = { signal?: AbortSignal };

export class PercApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string, public readonly retryAfter: string | null = null) {
    super(message); this.name = "PercApiError";
  }
}
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const address = (v: string) => { if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v)) throw new TypeError("Expected a Solana market address."); return v; };

/** Convert API decimal text into exact six-decimal units, without floating-point rounding. */
export function percDecimalUnits(amount: string): bigint {
  if (!/^-?\d+\.\d{6}$/.test(amount)) throw new TypeError("Expected exact six-decimal amount text.");
  const negative = amount.startsWith("-"), [whole, fraction] = amount.replace(/^-/, "").split(".");
  const units = BigInt(whole!) * 1_000_000n + BigInt(fraction!);
  return negative ? -units : units;
}

export class PercClient {
  private readonly base: string;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;
  private readonly credentials: "omit" | "same-origin";
  constructor(options: { baseUrl?: string; fetch?: typeof fetch; timeoutMs?: number; credentials?: "omit" | "same-origin" } = {}) {
    const url = new URL(options.baseUrl ?? "https://solanapercolator.com/api/public/v1");
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) throw new TypeError("Use an HTTP API base URL without credentials, query or fragment.");
    this.base = url.href.replace(/\/+$/, ""); this.fetcher = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.credentials = options.credentials ?? "omit";
    if (!Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0 || this.timeoutMs > 120_000) throw new TypeError("timeoutMs must be between 1 and 120000.");
  }
  private async read<T>(path: string, query: object = {}, options: PercRequest = {}): Promise<PercResponse<T>> {
    const url = new URL(`${this.base}${path}`);
    for (const [key, value] of Object.entries(query)) if (value !== undefined) url.searchParams.set(key, String(value));
    const controller = new AbortController();
    const cancel = () => controller.abort(options.signal?.reason);
    if (options.signal?.aborted) cancel(); else options.signal?.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(() => controller.abort(new Error("PERC API request timed out.")), this.timeoutMs);
    try {
      const fetcher = this.fetcher;
      const response = await fetcher(url, { method: "GET", headers: { accept: "application/json" }, credentials: this.credentials, signal: controller.signal });
      let body: unknown;
      try { body = await response.json(); } catch { throw new PercApiError(response.status, "invalid_response", "PERC API did not return JSON."); }
      if (!response.ok) {
        const error = record(body) && record(body["error"]) ? body["error"] : null;
        throw new PercApiError(response.status, typeof error?.["code"] === "string" ? error["code"] : "http_error", typeof error?.["message"] === "string" ? error["message"] : `PERC API answered ${response.status}.`, response.headers.get("retry-after"));
      }
      if (!record(body) || !("data" in body) || !record(body["meta"]) || typeof body["meta"]["readAt"] !== "string" || typeof body["meta"]["network"] !== "string") throw new PercApiError(response.status, "invalid_response", "PERC API response envelope is invalid.");
      // Endpoint types describe v1; the envelope is checked, not every nested chain field.
      return body as PercResponse<T>;
    } finally { clearTimeout(timer); options.signal?.removeEventListener("abort", cancel); }
  }
  index(options?: PercRequest) { return this.read<Record<string, unknown>>("", {}, options); }
  markets(query: PercMarketsFilter = {}, options?: PercRequest) { return this.read<PercMarket[]>("/markets", query, options); }
  market(market: string, options?: PercRequest) { return this.read<PercMarket>(`/markets/${address(market)}`, {}, options); }
  pools(query: PercPage & { coin?: string } = {}, options?: PercRequest) { return this.read<PercPool[]>("/pools", query, options); }
  coins(query: PercCoinsFilter = {}, options?: PercRequest) { return this.read<PercCoin[]>("/coins", query, options); }
  trades(market: string, query: PercCursor = {}, options?: PercRequest) { return this.read<PercTrade[]>(`/markets/${address(market)}/trades`, query, options); }
  prices(market: string, query: PercCursor = {}, options?: PercRequest) { return this.read<PercPrice[]>(`/markets/${address(market)}/prices`, query, options); }
  positions(market: string, options?: PercRequest) { return this.read<PercPositions | null>(`/markets/${address(market)}/positions`, {}, options); }
  poolHistory(market: string, query: PercCursor = {}, options?: PercRequest) { return this.read<PercPoolReading[]>(`/markets/${address(market)}/pool-history`, query, options); }
  stats(options?: PercRequest) { return this.read<PercStats>("/stats", {}, options); }
  /** The address of the live trade stream (server-sent events), for EventSource or any SSE reader. This client opens nothing itself. */
  streamUrl(query: { market?: string; after?: number } = {}): string {
    const url = new URL(`${this.base}/stream`);
    if (query.market !== undefined) url.searchParams.set("market", address(query.market));
    if (query.after !== undefined) { if (!Number.isSafeInteger(query.after) || query.after < 0) throw new TypeError("after must be an event id."); url.searchParams.set("after", String(query.after)); }
    return url.href;
  }
  burns(options?: PercRequest) { return this.read<PercBurns>("/burns", {}, options); }
  /** Bounded streaming pagination; throws rather than silently returning an incomplete export. */
  async *marketPages(query: PercMarketsFilter = {}, options: PercRequest & { maxPages?: number } = {}): AsyncGenerator<PercResponse<PercMarket[]>> {
    const max = this.pageCap(options.maxPages); let offset = query.offset ?? 0;
    for (let i = 0; i < max; i++) {
      const page = await this.markets({ ...query, offset }, options);
      if (!Array.isArray(page.data)) throw new PercApiError(200, "invalid_response", "Expected a market list.");
      yield page;
      if (!page.data.length) return;
      offset += page.data.length;
      if (typeof page.meta.total === "number" && offset >= page.meta.total) return;
    }
    throw new PercApiError(200, "page_limit", "Page cap reached; resume from the last offset. Export is incomplete.");
  }
  async *tradePages(market: string, query: PercCursor = {}, options: PercRequest & { maxPages?: number } = {}): AsyncGenerator<PercResponse<PercTrade[]>> {
    const max = this.pageCap(options.maxPages); let before = query.before;
    for (let i = 0; i < max; i++) {
      const page = await this.trades(market, { ...query, ...(before === undefined ? {} : { before }) }, options);
      if (!Array.isArray(page.data)) throw new PercApiError(200, "invalid_response", "Expected a trade list.");
      const next = page.meta.nextBefore;
      if (next !== null && (typeof next !== "number" || !Number.isSafeInteger(next) || next <= 0 || (before !== undefined && next >= before))) throw new PercApiError(200, "invalid_cursor", "The trade cursor did not move backwards.");
      yield page;
      if (next === null) return;
      before = next;
    }
    throw new PercApiError(200, "page_limit", "Page cap reached; resume from nextBefore. Export is incomplete.");
  }
  private pageCap(value = 100) { if (!Number.isSafeInteger(value) || value < 1 || value > 10_000) throw new TypeError("maxPages must be between 1 and 10000."); return value; }
}