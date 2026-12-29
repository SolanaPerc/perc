import { describe, expect, it } from "vitest";
import { percTickRead, percBookRead, percCandleFollows, percCandleRead, percCandlesList, percTradesMerge, percTradesRead } from "../lib/perp-live";

const row = { t: 1798385220000, T: 1798385279999, s: "BTC", i: "1m", o: "49918.0", c: "49930.0", h: "49930.0", l: "49907.0", v: "29.38466", n: 242 };
describe("PERC live market data", () => {
  it("reads a candle exactly as the feed sent it", () => {
    expect(percCandleRead(row, "BTC", "1m")).toEqual({ time: 1798385220, open: 49918, high: 49930, low: 49907, close: 49930, volume: 29.38466 });
  });
  it("never draws a candle of another coin, another interval, or an impossible one", () => {
    expect(percCandleRead(row, "ETH", "1m")).toBeNull();
    expect(percCandleRead(row, "BTC", "5m")).toBeNull();
    expect(percCandleRead({ ...row, h: "49900.0" })).toBeNull();
    expect(percCandleRead({ ...row, c: "abc" })).toBeNull();
    expect(percCandleRead(null)).toBeNull();
  });
  it("orders history oldest first with one candle per time", () => {
    const later = { ...row, t: row.t + 60_000 }, list = percCandlesList([later, row, { ...row, c: "49920.0" }, { bad: true }]);
    expect(list.map((c) => c.time)).toEqual([1798385220, 1798385280]);
    expect(list[0]!.close).toBe(49920);
    expect(percCandlesList("nothing")).toEqual([]);
  });
  it("lets a live candle update or follow the newest one, never rewrite the past", () => {
    const last = percCandleRead(row)!;
    expect(percCandleFollows(last, { ...last, close: 1 })).toBe(true);
    expect(percCandleFollows(last, { ...last, time: last.time + 60 })).toBe(true);
    expect(percCandleFollows(last, { ...last, time: last.time - 60 })).toBe(false);
  });
  it("reads the order book with running totals and the spread", () => {
    const book = percBookRead({ coin: "BTC", levels: [[{ px: "100", sz: "1" }, { px: "99", sz: "2" }, { px: "bad", sz: "2" }], [{ px: "101", sz: "0.5" }, { px: "102", sz: "1.5" }]] }, "BTC");
    expect(book!.bids).toEqual([{ price: 100, size: 1, total: 1 }, { price: 99, size: 2, total: 3 }]);
    expect(book!.asks[1]).toEqual({ price: 102, size: 1.5, total: 2 });
    expect(book!.spread).toBe(1);
    expect(book!.depth).toBe(3);
    expect(percBookRead({ coin: "ETH", levels: [[], []] }, "BTC")).toBeNull();
    expect(percBookRead({ coin: "BTC", levels: [[], []] }, "BTC")).toBeNull();
  });
  it("reads trades newest first and keeps no repeats", () => {
    const a = { coin: "BTC", side: "B", px: "100", sz: "1", time: 2, tid: 7 }, b = { coin: "BTC", side: "A", px: "99", sz: "2", time: 3, tid: 8 };
    const trades = percTradesRead([a, b, { ...a, coin: "ETH" }, { ...a, side: "X" }], "BTC");
    expect(trades.map((t) => [t.price, t.buy])).toEqual([[99, false], [100, true]]);
    expect(percTradesMerge(trades, trades)).toHaveLength(2);
    expect(percTradesMerge(trades, percTradesRead([{ ...a, time: 9, tid: 9 }], "BTC"), 2).map((t) => t.time)).toEqual([9, 3]);
  });
  it("reads the newest trade of a followed coin as the instant price, and nothing else", () => {
    const row = { coin: "SOL", side: "B", px: "59.61", sz: "2", time: 1000, tid: 1 };
    const text = JSON.stringify({ channel: "trades", data: [row, { ...row, px: "59.70", time: 2000, tid: 2 }] });
    expect(percTickRead(text, ["SOL"])).toEqual({ coin: "SOL", price: 59.7, at: 2000 });
    expect(percTickRead(text, ["BTC"])).toBeNull();
    expect(percTickRead(JSON.stringify({ channel: "l2Book", data: [row] }), ["SOL"])).toBeNull();
    expect(percTickRead(JSON.stringify({ channel: "trades", data: [{ ...row, px: "0" }] }), ["SOL"])).toBeNull();
    expect(percTickRead("not json", ["SOL"])).toBeNull();
    const quote = (bid: string | null, ask: string | null) => JSON.stringify({ channel: "bbo", data: { coin: "SOL", time: 3000, bbo: [bid && { px: bid, sz: "1", n: 1 }, ask && { px: ask, sz: "1", n: 1 }] } });
    expect(percTickRead(quote("59.90", "60.00"), ["SOL"])).toEqual({ coin: "SOL", price: 59.95, at: 3000 });
    expect(percTickRead(quote("60.10", "60.00"), ["SOL"])).toBeNull();
    expect(percTickRead(quote("59.90", null), ["SOL"])).toBeNull();
  });
});
