import { describe, expect, it } from "vitest";
import { PERC_API_ENDPOINTS, PERC_API_PAGE, percApiAddress, percApiAmount, percApiCoin, percApiCursor, percApiMarket, percApiOpenapi, percApiPage, percApiPool, percApiText, percApiTrade, percApiStreamEvent, PERC_API_STREAM, type PercApiRow } from "@/lib/perc-api";
import { PERC_MARGIN_PERC, PERC_NET } from "@/lib/perp-network";

const q = (text: string) => new URLSearchParams(text);
const row: PercApiRow = { market: "3PAK7dqyJwfuVSHXFpEcbyqrGFmAqCGh3J5qpbkgZsF7", dex: "7D5agcqqMKGGNaUm6msEXLJGE8MAEJmmXqcksZqztKVt", coin: PERC_MARGIN_PERC, launcher: "7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB", name: "Solana", symbol: "SOL", signature: "sig", confirmed_at: "2026-12-28T01:31:34Z", fee_destination: "dev", underlying: null, adapter_cfg: "cfg", amm_ctx: "rules", lp_portfolio: "pool", feed: "feed" };

describe("PERC public API rules", () => {
  it("states amounts as exact six-decimal text, never a float", () => {
    expect(percApiAmount(10_002_858_441n)).toBe("10002.858441");
    expect(percApiAmount("1")).toBe("0.000001");
    expect(percApiAmount(3999999903.4)).toBe("3999.999903");
    expect(percApiAmount(-1_500_000n)).toBe("-1.500000");
    expect(percApiAmount(null)).toBeNull();
    expect(percApiAmount("abc")).toBeNull();
  });
  it("keeps a page inside its limits whatever the caller sends", () => {
    expect(percApiPage(q(""))).toEqual({ limit: PERC_API_PAGE.size, offset: 0 });
    expect(percApiPage(q("limit=100000&offset=7"))).toEqual({ limit: PERC_API_PAGE.max, offset: 7 });
    expect(percApiPage(q("limit=0&offset=-3"))).toEqual({ limit: PERC_API_PAGE.size, offset: 0 });
    expect(percApiPage(q("limit=1e9&offset=abc"))).toEqual({ limit: PERC_API_PAGE.size, offset: 0 });
    expect(percApiPage(q("limit=400"), PERC_API_PAGE.pricesMax).limit).toBe(400);
    expect(percApiCursor(q("before=330"))).toBe(330);
    expect(percApiCursor(q("before=0"))).toBeNull();
    expect(percApiCursor(q("before=1;drop"))).toBeNull();
  });
  it("strips filter syntax from search text and accepts only address-shaped addresses", () => {
    expect(percApiText("sol),market.neq.x")).toBe("solmarketneqx");
    expect(percApiText("%_*")).toBe("");
    expect(percApiText(null)).toBe("");
    expect(percApiAddress(row.market)).toBe(true);
    expect(percApiAddress("nope")).toBe(false);
    expect(percApiAddress("00000000-0000-4000-8000-000000000001")).toBe(false);
  });
  it("resolves a margin coin by name or mint and refuses any other", () => {
    expect(percApiCoin(null)).toBe("");
    expect(percApiCoin("perc")).toBe(PERC_MARGIN_PERC);
    expect(percApiCoin("USDC")).toBe(PERC_NET.coin);
    expect(percApiCoin(PERC_MARGIN_PERC)).toBe(PERC_MARGIN_PERC);
    expect(percApiCoin("doge")).toBeNull();
  });
  it("passes on what Solana did not answer as null instead of filling it in", () => {
    const m = percApiMarket(row, null, null, "https://x");
    expect(m.engine).toBeNull();
    expect(m.recent24h).toBeNull();
    expect(m.priceFeed).toMatchObject({ state: "unread", age: null });
    expect(m.tradable).toBe(true);
    const p = percApiPool(row, null, "https://x");
    expect(p.balance).toBeNull();
    expect(p.position).toBeNull();
    expect(percApiMarket({ ...row, amm_ctx: null }, null, undefined, "https://x")).toMatchObject({ tradable: false, pool: null, priceFeed: null, recent24h: { trades: 0, volume: "0.000000" } });
  });
  it("never publishes a yield, and counts locked margin in a pool's balance", () => {
    const p = percApiPool(row, { engine: null, feed: { state: "live", age: 5, limit: 120, slots: false }, pool: { capital: 9_000_000n, lockedMargin: 1_000_000n, long: false, size: 2_500_000n } }, "https://x");
    expect(p.yield.apy).toBeNull();
    expect(p).toMatchObject({ balance: "10.000000", capital: "9.000000", lockedMargin: "1.000000", access: "launcher-only", position: { side: "short", size: "2.500000" }, priceFeed: { state: "fresh", age: 5, ageUnit: "seconds" } });
  });
  it("gives no result for a shared vault: its depositors' money is not a profit", () => {
    const vault = { ...row, coin: PERC_NET.coin, market: "4hEopW7M3V1czUtAHQHL5rQL5o89ntCbNtZdMUKbBJ1Y", lp_portfolio: "5StdD8CopQAemjzf86EQoe6ptFHSNi1xWJLy35FPYV2x" };
    const read = { engine: null, feed: null, pool: { capital: 2_001_581n, lockedMargin: 0n, long: null, size: 0n } }, flow = { deposited: 0n, withdrawn: 0n, complete: true };
    expect(percApiPool(vault, read, "https://x", flow)).toMatchObject({ access: "shared-vault", balance: "2.001581", ownerDeposited: null, ownerWithdrawn: null, resultSinceLaunch: null, resultNote: "Not counted for a shared vault" });
    expect(percApiPool(row, read, "https://x", flow)).toMatchObject({ access: "launcher-only", ownerDeposited: "0.000000", resultSinceLaunch: "2.001581", resultNote: null });
  });
  it("labels a trade's price as the market price and tells orders from liquidations", () => {
    const base = { id: 1, signature: "s", wallet: "w", account: "a", qty: 33577803, price: 59563157, at: "t" };
    expect(percApiTrade({ ...base, kind: "sell" }, (s) => `e/${s}`)).toMatchObject({ type: "order", side: "sell", liquidatedSide: null, size: "33.577803", marketPrice: "59.563157", explorer: "e/s" });
    expect(percApiTrade({ ...base, kind: "liq_long" }, (s) => s)).toMatchObject({ type: "liquidation", side: null, liquidatedSide: "long" });
  });
  it("describes every endpoint in the OpenAPI file, all read-only", () => {
    const spec = percApiOpenapi("https://x") as { paths: Record<string, Record<string, unknown>> };
    expect(Object.keys(spec.paths)).toHaveLength(PERC_API_ENDPOINTS.length);
    for (const methods of Object.values(spec.paths)) expect(Object.keys(methods)).toEqual(["get"]);
  });
  it("documents the real response envelope, decimal precision and price page limit", () => {
    const spec = percApiOpenapi("https://x");
    expect(spec.components.schemas.Amount).toMatchObject({ type: ["string", "null"], pattern: "^-?[0-9]+\\.[0-9]{6}$" });
    expect(JSON.stringify(spec.paths["/markets"])).toContain('#/components/schemas/Market');
    expect(JSON.stringify(spec.paths["/markets/{market}/prices"])).toContain('"maximum":500');
    expect(JSON.stringify(spec.paths["/markets"])).toContain('"required":["data","meta"]');
  });
  it("writes a stream event on single lines so a value cannot start another event", () => {
    expect(percApiStreamEvent(7, "trade", { market: "m", note: "a\nevent: end\r\nb" })).toBe('id: 7\nevent: trade\ndata: {"market":"m","note":"a\\nevent: end\\r\\nb"}\n\n');
    expect(percApiStreamEvent(null, "ready", { after: 0 })).toBe('event: ready\ndata: {"after":0}\n\n');
    expect(PERC_API_STREAM.lifeMs).toBeLessThanOrEqual(300_000);
  });
  it("describes the stream as events, not JSON, and gives pool history the wider page", () => {
    const spec = percApiOpenapi("https://x");
    expect(JSON.stringify(spec.paths["/stream"])).toContain("text/event-stream");
    expect(JSON.stringify(spec.paths["/markets/{market}/pool-history"])).toContain('"maximum":500');
  });
});
