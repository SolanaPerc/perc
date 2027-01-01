import { describe, expect, it } from "vitest";
import { PERC_COIN_ADDRESS, PERC_COIN_POOL, percCoinCandles, percCoinCandlesUrl, percCoinPrice, percCoinStats, percCoinStreamTrade, percCoinSwapsInLogs, percCoinTrades, percCoinWithTrades } from "@/lib/perc-coin";
import swaps from "./fixtures/perc-coin-swaps.json";

describe("PERC coin chart", () => {
  it("reads candles oldest first and drops rows that are not real candles", () => {
    const raw = { data: { attributes: { ohlcv_list: [[200, 2, 3, 1, 2.5, 10], [100, 1, 2, 0.5, 1.5, 4], [300, 2, 1, 1, 2, 5], [400, 0, 1, 0, 1, 5], ["x", 1, 1, 1, 1, 1], [500, 1, 2]] } } };
    expect(percCoinCandles(raw)).toEqual([{ time: 100, open: 1, high: 2, low: 0.5, close: 1.5, volume: 4 }, { time: 200, open: 2, high: 3, low: 1, close: 2.5, volume: 10 }]);
    expect(percCoinCandles(null)).toEqual([]);
    expect(percCoinCandles({ data: {} })).toEqual([]);
  });
  it("asks for the candle size the visitor picked", () => {
    expect(percCoinCandlesUrl("15m")).toContain(`${PERC_COIN_POOL}/ohlcv/minute?aggregate=15`);
    expect(percCoinCandlesUrl("4h")).toContain("/ohlcv/hour?aggregate=4");
    expect(percCoinCandlesUrl("1d")).toContain("/ohlcv/day?aggregate=1");
  });
  it("keeps only trades of the coin, newest first, priced in dollars", () => {
    const trade = (id: string, at: string, more: Record<string, unknown>) => ({ id, attributes: { tx_hash: `tx-${id}`, block_timestamp: at, volume_in_usd: "6.1", ...more } });
    const raw = { data: [
      trade("a", "2026-12-27T18:00:00Z", { kind: "buy", to_token_address: PERC_COIN_ADDRESS, price_to_in_usd: "0.00009", price_from_in_usd: "61" }),
      trade("b", "2026-12-27T18:05:00Z", { kind: "sell", from_token_address: PERC_COIN_ADDRESS, price_from_in_usd: "0.00008", price_to_in_usd: "61" }),
      trade("c", "2026-12-27T18:06:00Z", { kind: "buy", to_token_address: "another coin", price_to_in_usd: "5" }),
      trade("d", "never", { kind: "buy", to_token_address: PERC_COIN_ADDRESS, price_to_in_usd: "0.00009" }),
    ] };
    expect(percCoinTrades(raw)).toEqual([
      { id: "b", time: Date.parse("2026-12-27T18:05:00Z"), buy: false, price: 0.00008, usd: 6.1, tx: "tx-b" },
      { id: "a", time: Date.parse("2026-12-27T18:00:00Z"), buy: true, price: 0.00009, usd: 6.1, tx: "tx-a" },
    ]);
    expect(percCoinTrades({ data: "x" })).toEqual([]);
  });
  it("reads the pool's price and totals only from the coin's own pool", () => {
    const attributes = { address: PERC_COIN_POOL, base_token_price_usd: "0.0000915", price_change_percentage: { h24: "273.884" }, volume_usd: { h24: "510000" }, fdv_usd: "91088.1" };
    expect(percCoinStats({ data: { attributes: { ...attributes, quote_token_price_usd: "61.2" } } })).toEqual({ price: 0.0000915, change24h: 2.73884, volume24h: 510000, value: 91088.1, solUsd: 61.2 });
    expect(percCoinStats({ data: { attributes: { ...attributes, address: "another pool" } } })).toBeNull();
    expect(percCoinStats({ data: { attributes: { ...attributes, base_token_price_usd: "0" } } })).toBeNull();
    expect(percCoinStats({ data: { attributes: { address: PERC_COIN_POOL, base_token_price_usd: "1" } } })).toEqual({ price: 1, change24h: null, volume24h: null, value: null, solUsd: null });
  });
  it("shows a tiny price with four meaningful digits", () => {
    expect(percCoinPrice(0.00009152797)).toBe("0.00009153");
    expect(percCoinPrice(0.0123456)).toBe("0.01235");
  });
  it("moves the newest candle with real trades and opens the next one when a trade is past it", () => {
    const last = { time: 900, open: 1, high: 1.2, low: 0.9, close: 1.1, volume: 50 };
    const trade = (second: number, price: number, usd = 5) => ({ id: String(second), time: second * 1000, buy: true, price, usd, tx: "t" });
    expect(percCoinWithTrades(last, [trade(950, 1.3), trade(940, 0.8), trade(100, 9)], 900)).toEqual([{ time: 900, open: 1, high: 1.3, low: 0.8, close: 1.3, volume: 50 }]);
    expect(percCoinWithTrades(last, [trade(1850, 1.5, 7), trade(1900, 1.4, 3)], 900)).toEqual([{ time: 1800, open: 1.1, high: 1.5, low: 1.1, close: 1.4, volume: 10 }]);
    expect(percCoinWithTrades(last, [], 900)).toEqual([]);
  });
  it("reads real swaps from Solana's own transaction logs with the amounts the pool's vaults moved by", () => {
    const decode = (text: string) => new Uint8Array(Buffer.from(text, "base64"));
    expect(swaps.length).toBe(2);
    for (const real of swaps) {
      const sol = BigInt(real.vaultSolDelta), coin = BigInt(real.vaultCoinDelta), abs = (v: bigint) => (v < 0n ? -v : v);
      // SOL arriving in the pool is somebody buying the coin
      expect(percCoinSwapsInLogs(real.logs, decode)).toEqual([{ buy: sol > 0n, lamports: abs(sol).toString(), units: abs(coin).toString() }]);
    }
    expect(percCoinSwapsInLogs(["Program data: AAAA", "Program log: hi", 7], decode)).toEqual([]);
    expect(percCoinSwapsInLogs(null, decode)).toEqual([]);
  });
  it("prices a streamed swap in dollars and refuses one without a SOL price", () => {
    const message = { sig: "abc", i: 1, buy: true, lamports: "2000000000", units: "1000000000000" };
    expect(percCoinStreamTrade(message, 60, 5)).toEqual({ id: "abc:1", time: 5, buy: true, price: (2 / 1_000_000) * 60, usd: 120, tx: "abc" });
    expect(percCoinStreamTrade(message, null, 5)).toBeNull();
    expect(percCoinStreamTrade({ ...message, units: "0" }, 60, 5)).toBeNull();
    expect(percCoinStreamTrade({ ...message, lamports: "-1" }, 60, 5)).toBeNull();
  });
});

import { percAgo, percCoinTopPool, percCoinValues } from "@/lib/perc-coin";
describe("PERC launched coins' market data", () => {
  const pool = (address: string, base: string, price: string) => ({ attributes: { address, base_token_price_usd: price, fdv_usd: "1810.35", volume_usd: { h24: "12" }, price_change_percentage: { h24: "5" }, quote_token_price_usd: "60" }, relationships: { base_token: { data: { id: `solana_${base}` } } } });
  it("takes the first pool that prices this coin and skips pools where it is the other side", () => {
    expect(percCoinTopPool({ data: [pool("P1", "OTHER", "1"), pool("P2", "MINT", "0.0000018")] }, "MINT")).toMatchObject({ pool: "P2", price: 0.0000018, value: 1810.35, change24h: 0.05 });
    expect(percCoinTopPool({ data: [pool("P1", "OTHER", "1")] }, "MINT")).toBeNull();
    expect(percCoinTopPool(null, "MINT")).toBeNull();
    const opened = pool("P2", "MINT", "1"); expect(percCoinTopPool({ data: [opened] }, "MINT")!.born).toBeNull(); expect(percCoinTopPool({ data: [{ ...opened, attributes: { ...opened.attributes, pool_created_at: "2026-12-28T00:38:36Z" } }] }, "MINT")!.born).toBe(Date.UTC(2026, 11, 28, 0, 38, 36) / 1000);
  });
  it("keeps only values the source really gave", () => {
    expect(percCoinValues({ data: [{ attributes: { address: "A", fdv_usd: "962.7" } }, { attributes: { address: "B", fdv_usd: null } }] })).toEqual({ A: 962.7 });
  });
  it("says how long ago a coin launched and nothing for a bad or future time", () => {
    const now = Date.parse("2026-12-27T23:00:00Z");
    expect(percAgo("2026-12-27T22:54:34Z", now)).toBe("5m");
    expect(percAgo("2026-12-27T20:00:00Z", now)).toBe("3h");
    expect(percAgo("2026-12-15T23:00:00Z", now)).toBe("12d");
    expect(percAgo("2026-12-28T00:00:00Z", now)).toBe("");
    expect(percAgo("nope", now)).toBe("");
  });
});
