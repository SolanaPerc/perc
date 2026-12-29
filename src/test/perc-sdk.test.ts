// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { PercApiError, PercClient, percDecimalUnits } from "@/lib/perc-sdk";

const market = "3PAK7dqyJwfuVSHXFpEcbyqrGFmAqCGh3J5qpbkgZsF7";
const answer = (data: unknown, extra: object = {}) => new Response(JSON.stringify({ data, meta: { network: "mainnet", readAt: "2026-12-28T02:37:00Z", ...extra } }));
describe("read-only PERC SDK", () => {
  it("supports same-origin sessions for in-site reads without enabling cross-origin credentials", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(answer([]));
    await new PercClient({ fetch: transport, credentials: "same-origin" }).markets();
    expect(transport.mock.calls[0]?.[1]).toMatchObject({ method: "GET", credentials: "same-origin" });
  });
  it("does not bind a browser Fetch call to the client instance", async () => {
    let receiver: unknown = "unset";
    // The receiver itself is what this test records.
    // oxlint-disable-next-line typescript/no-this-alias
    const transport: typeof fetch = async function (this: unknown) { receiver = this; return answer([]); };
    await new PercClient({ fetch: transport }).markets();
    expect(receiver).toBeUndefined();
  });
  it("uses only GET and omits credentials while preserving filters and nulls", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(answer([{ balance: null }]));
    const result = await new PercClient({ fetch: transport }).pools({ coin: "PERC", limit: 5 });
    expect(result.data).toEqual([{ balance: null }]);
    expect(String(transport.mock.calls[0]?.[0])).toBe("https://solanapercolator.com/api/public/v1/pools?coin=PERC&limit=5");
    expect(transport.mock.calls[0]?.[1]).toMatchObject({ method: "GET", credentials: "omit" });
  });
  it("maps every address endpoint and rejects malformed addresses before fetch", async () => {
    const transport = vi.fn<typeof fetch>().mockImplementation(async () => answer(null));
    const client = new PercClient({ fetch: transport });
    await client.market(market); await client.positions(market); await client.trades(market); await client.prices(market);
    expect(transport.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([`/api/public/v1/markets/${market}`, `/api/public/v1/markets/${market}/positions`, `/api/public/v1/markets/${market}/trades`, `/api/public/v1/markets/${market}/prices`]);
    expect(() => client.market("../secrets")).toThrow("Solana market address");
    expect(transport).toHaveBeenCalledTimes(4);
  });
  it("retains API errors and Retry-After without automatically retrying", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ error: { code: "limited", message: "Later" } }), { status: 429, headers: { "retry-after": "10" } }));
    await expect(new PercClient({ fetch: transport }).burns()).rejects.toMatchObject({ status: 429, code: "limited", message: "Later", retryAfter: "10" });
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it("rejects invalid JSON and invalid envelopes", async () => {
    for (const response of [new Response("<html>"), new Response(JSON.stringify({ data: [], meta: {} }))]) {
      await expect(new PercClient({ fetch: vi.fn<typeof fetch>().mockResolvedValue(response) }).markets()).rejects.toBeInstanceOf(PercApiError);
    }
  });
  it("advances offsets by actual row counts even when a page is short", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValueOnce(answer([{}, {}], { total: 3 })).mockResolvedValueOnce(answer([{}], { total: 3 }));
    const pages = [];
    for await (const page of new PercClient({ fetch: transport }).marketPages({ limit: 50 })) pages.push(page);
    expect(pages).toHaveLength(2);
    expect(new URL(String(transport.mock.calls[1]?.[0])).searchParams.get("offset")).toBe("2");
  });
  it("follows trade cursors and rejects a nonmoving cursor", async () => {
    const transport = vi.fn<typeof fetch>().mockResolvedValueOnce(answer([{}], { nextBefore: 10 })).mockResolvedValueOnce(answer([], { nextBefore: null }));
    const client = new PercClient({ fetch: transport });
    for await (const page of client.tradePages(market)) expect(page.meta).toHaveProperty("nextBefore");
    expect(new URL(String(transport.mock.calls[1]?.[0])).searchParams.get("before")).toBe("10");
    const broken = new PercClient({ fetch: vi.fn<typeof fetch>().mockImplementation(async () => answer([{}], { nextBefore: 10 })) });
    await expect(async () => { for await (const _page of broken.tradePages(market)) { /* consume */ } }).rejects.toMatchObject({ code: "invalid_cursor" });
  });
  it("never calls a bounded partial export complete", async () => {
    const client = new PercClient({ fetch: vi.fn<typeof fetch>().mockImplementation(async () => answer([{}], { total: 100 })) });
    await expect(async () => { for await (const _page of client.marketPages({}, { maxPages: 1 })) { /* consume */ } }).rejects.toMatchObject({ code: "page_limit" });
  });
  it("forwards cancellation and times out a stalled request", async () => {
    const stalled: typeof fetch = async (_url, init) => new Promise((_resolve, reject) => {
      const signal = init?.signal;
      if (signal?.aborted) reject(signal.reason);
      else signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    const controller = new AbortController(); controller.abort(new Error("Cancelled"));
    await expect(new PercClient({ fetch: stalled }).markets({}, { signal: controller.signal })).rejects.toThrow("Cancelled");
    await expect(new PercClient({ fetch: stalled, timeoutMs: 5 }).markets()).rejects.toThrow("timed out");
  });
  it("converts large and negative decimal values exactly, never rounding", () => {
    expect(percDecimalUnits("9007199254740993.123456")).toBe(9007199254740993123456n);
    expect(percDecimalUnits("-0.000001")).toBe(-1n);
    expect(() => percDecimalUnits("1.1234567")).toThrow();
    expect(() => new PercClient({ baseUrl: "https://user:pass@example.com" })).toThrow();
  });
  it("builds the stream address without opening a connection", () => {
    const calls = vi.fn();
    const client = new PercClient({ baseUrl: "https://x/api/public/v1", fetch: calls });
    expect(client.streamUrl({ market: "3PAK7dqyJwfuVSHXFpEcbyqrGFmAqCGh3J5qpbkgZsF7", after: 12 })).toBe("https://x/api/public/v1/stream?market=3PAK7dqyJwfuVSHXFpEcbyqrGFmAqCGh3J5qpbkgZsF7&after=12");
    expect(() => client.streamUrl({ after: -1 })).toThrow(TypeError);
    expect(() => client.streamUrl({ market: "bad" })).toThrow(TypeError);
    expect(calls).not.toHaveBeenCalled();
  });
});