import { describe, expect, it } from "vitest";
import { percEntry, percFeedSay, percFeedState, percFindCoins, percFindMarkets, percPnl, percSortMarkets } from "@/lib/perc-discover";

describe("price-feed status", () => {
  it("is live up to the engine's limit, stale past it, and unread without a reading", () => {
    expect(percFeedState(0, 120)).toBe("live");
    expect(percFeedState(120, 120)).toBe("live");
    expect(percFeedState(121, 120)).toBe("stale");
    expect(percFeedState(null, 120)).toBe("unread");
    // A price PERC posts inside each order is never "stale" between orders, and is still unread when not read.
    expect(percFeedState(18_000, 150, true)).toBe("onorder");
    expect(percFeedState(100, 150, true)).toBe("live");
    expect(percFeedState(null, 150, true)).toBe("unread");
  });
  it("says what a stale feed stops and what it leaves alone", () => {
    expect(percFeedSay("BTC", "stale", 720)).toBe("The BTC price last updated 12 minutes ago. Launching and trading BTC wait until it updates; deposits and positions are untouched.");
    expect(percFeedSay("BTC", "unread", null)).toMatch(/Nothing is assumed/);
    expect(percFeedSay("SOL", "live", 4)).toMatch(/4 seconds ago/);
  });
});

describe("finding markets and coins", () => {
  const markets = [
    { market: "MktSol", name: "Solana", symbol: "SOL", coin: "USDC", tradable: true },
    { market: "MktGold", name: "Gold", symbol: "XAU", coin: "PERC", tradable: true },
    { market: "MktCoin", name: "Sat Rush", symbol: "RUSH", coin: "USDC", underlying: "RushMint", tradable: false },
  ];
  it("matches ticker or name, an exact address, the native coin and tradable only", () => {
    expect(percFindMarkets(markets, {}).length).toBe(3);
    expect(percFindMarkets(markets, { text: "sol" }).map((m) => m.symbol)).toEqual(["SOL"]);
    expect(percFindMarkets(markets, { text: " gold " }).map((m) => m.symbol)).toEqual(["XAU"]);
    expect(percFindMarkets(markets, { text: "rushmint" }).map((m) => m.symbol)).toEqual(["RUSH"]);
    expect(percFindMarkets(markets, { text: "mkt" })).toEqual([]);
    expect(percFindMarkets(markets, { coin: "PERC" }).map((m) => m.symbol)).toEqual(["XAU"]);
    expect(percFindMarkets(markets, { tradable: true }).map((m) => m.symbol)).toEqual(["SOL", "XAU"]);
  });
  it("finds coins by ticker with or without $, by name, by exact address and by venue", () => {
    const coins = [{ mint: "MintA", name: "No Wallet", symbol: "NOWALLET", venue: "pump" as const }, { mint: "MintB", name: "Long", symbol: "LONG", venue: "meteora" as const }];
    expect(percFindCoins(coins, { text: "$nowal" }).map((c) => c.mint)).toEqual(["MintA"]);
    expect(percFindCoins(coins, { text: "mintb" }).map((c) => c.mint)).toEqual(["MintB"]);
    expect(percFindCoins(coins, { venue: "meteora" }).map((c) => c.mint)).toEqual(["MintB"]);
    expect(percFindCoins(coins, { text: "wallet", venue: "meteora" })).toEqual([]);
  });
});

describe("a position's entry and profit", () => {
  const U = 1_000_000n, buy = (qty: bigint, price: bigint) => ({ long: true, qty: qty * U, price: price * U }), sell = (qty: bigint, price: bigint) => ({ long: false, qty: qty * U, price: price * U });
  it("averages buys, keeps the average when part is sold, and restarts when the side flips", () => {
    expect(percEntry([buy(1n, 100n), buy(1n, 200n)], { long: true, size: 2n * U })).toBe(150n * U);
    expect(percEntry([buy(2n, 100n), sell(1n, 300n)], { long: true, size: 1n * U })).toBe(100n * U);
    expect(percEntry([buy(1n, 100n), sell(3n, 120n)], { long: false, size: 2n * U })).toBe(120n * U);
    expect(percEntry([buy(1n, 100n), sell(1n, 120n), sell(2n, 90n)], { long: false, size: 2n * U })).toBe(90n * U);
  });
  it("gives no entry when the saved orders do not add up to the position on Solana", () => {
    expect(percEntry([buy(1n, 100n)], { long: true, size: 2n * U })).toBeNull();
    expect(percEntry([buy(1n, 100n)], { long: false, size: 1n * U })).toBeNull();
    expect(percEntry([], { long: true, size: 1n * U })).toBeNull();
    expect(percEntry([buy(1n, 100n), sell(1n, 100n)], { long: true, size: 1n * U })).toBeNull();
  });
  it("profit is the price move times the size, with the sign of the side", () => {
    expect(percPnl({ long: true, size: 2n * U, entry: 100n * U, mark: 110n * U })).toBe(20n * U);
    expect(percPnl({ long: false, size: 2n * U, entry: 100n * U, mark: 110n * U })).toBe(-20n * U);
    expect(percPnl({ long: false, size: U / 2n, entry: 100n * U, mark: 90n * U })).toBe(5n * U);
  });
});

describe("sizing an order by the amount behind it and a chosen leverage", () => {
  it("size is amount times leverage over the price, rounded down", async () => {
    const { percSizeFor, percLeverageChoices } = await import("@/lib/perp-trade"), U = 1_000_000n;
    expect(percSizeFor(100n * U, 3, 150n * U)).toBe(2n * U);
    expect(percSizeFor(100n * U, 1, 150n * U)).toBe(666_666n);
    expect(percSizeFor(0n, 3, 150n * U)).toBe(0n);
    expect(percSizeFor(100n * U, 3, 0n)).toBe(0n);
    expect(percSizeFor(100n * U, 2.5, 150n * U)).toBe(0n);
    expect(percLeverageChoices(10)).toEqual([1, 2, 3, 4, 5, 10]);
    expect(percLeverageChoices(7)).toEqual([1, 2, 3, 4, 5, 7]);
    expect(percLeverageChoices(1)).toEqual([1]);
    expect(Math.max(...percLeverageChoices(20))).toBe(20);
  });
});

describe("percSortMarkets", () => {
  const ms = [{ market: "a", symbol: "SOL", coin: "usdc" }, { market: "b", symbol: "BTC", coin: "perc" }, { market: "c", symbol: "ETH", coin: "usdc" }, { market: "d", symbol: "XAU", coin: "perc" }];
  const trades: Record<string, number> = { a: 2, b: 9, c: 2 }, pools: Record<string, bigint> = { a: 100n, b: 10_000n, c: 1_000n };
  const read = { trades: (k: string) => trades[k] ?? null, pool: (k: string) => pools[k] ?? null, coinRank: (c: string) => (c === "usdc" ? 0 : 1) };
  it("puts the most traded first, keeps ties in place and unread markets last", () => {
    expect(percSortMarkets(ms, "traded", read).map((m) => m.market)).toEqual(["b", "a", "c", "d"]);
  });
  it("compares pools only inside one native coin, USDC first, unread last", () => {
    expect(percSortMarkets(ms, "pool", read).map((m) => m.market)).toEqual(["c", "a", "b", "d"]);
  });
  it("sorts by ticker", () => {
    expect(percSortMarkets(ms, "name", read).map((m) => m.symbol)).toEqual(["BTC", "ETH", "SOL", "XAU"]);
  });
});
describe("coin discovery ordering", () => {
  it("orders by verified launch time or ticker, without changing input", async () => {
    const { percSortCoins } = await import("@/lib/perc-discover");
    const coins = [{ mint: "a", name: "A", symbol: "Z", venue: "pump" as const, confirmedAt: "2026-12-27T01:00:00Z" }, { mint: "b", name: "B", symbol: "A", venue: "meteora" as const, confirmedAt: "2026-12-28T01:00:00Z" }];
    expect(percSortCoins(coins, "newest").map((c) => c.mint)).toEqual(["b", "a"]);
    expect(percSortCoins(coins, "oldest").map((c) => c.mint)).toEqual(["a", "b"]);
    expect(percSortCoins(coins, "symbol").map((c) => c.mint)).toEqual(["b", "a"]);
    expect(coins[0]?.mint).toBe("a");
  });
});
