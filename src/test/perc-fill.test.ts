import { describe, expect, it } from "vitest";
import recorded from "./fixtures/perc-fill.json";
import accounts from "./fixtures/perp-trade-accounts.json";
import { percBehindWords, percMarkAfter, percOrderTerms, percQuoteAt, percReadPricing, type PercPricing } from "@/lib/perc-fill";
import { percReadMarket, percReadFeed, percWorstPrice } from "@/lib/perp-trade";

const orders = recorded.orders.map((o) => ({ ...o, qty: BigInt(o.qty), fill: o.fill === null ? null : BigInt(o.fill), pool: o.pool && { long: o.pool.long, size: BigInt(o.pool.size) },
  p: Object.fromEntries(Object.entries(o.pricing).map(([k, v]) => [k, typeof v === "string" ? BigInt(v) : v])) as unknown as PercPricing }));
const bytes = (k: keyof typeof accounts.accounts) => new Uint8Array(Buffer.from(accounts.accounts[k].data, "base64"));

describe("the pool's quote inside an order's own transaction", () => {
  it("is the deployed programs' quote to the last unit, for every recorded order", () => {
    expect(orders.length).toBeGreaterThan(30);
    for (const o of orders) if (o.fill !== null) expect(percQuoteAt(o.p, percMarkAfter(o.p), o)).toBe(o.fill);
  });
  it("tells beforehand which of them the programs refuse", () => {
    for (const o of orders) {
      const t = percOrderTerms(o.p, { ...o, mark: o.p.mark });
      expect({ behind: t.behind }).toEqual({ behind: o.code !== null });
      if (o.fill !== null && !t.behind) expect(o.long ? o.fill <= t.limit : o.fill >= t.limit).toBe(true);
    }
    expect(new Set(orders.map((o) => `${o.code}`)).size).toBeGreaterThan(1);
  });
});

describe("an order's limit", () => {
  const p = (over: Partial<PercPricing>): PercPricing => ({ mark: 100_000_000n, feed: 100_000_000n, conf: 0n, empty: true, stepBps: 50n, bandBps: 500n, feeBps: 10n, baseBps: 5n, reduceBps: 5n, skewBps: 2n, impactBps: 5n, confBps: 10_000n, maxInv: 4_000_000n, maxFill: 1_000_000n, ...over });
  const open = { qty: 100_000n, pool: null, reduces: false, slippageBps: 50 };
  it("lets a first order through however far the stored market price is, and still means the chosen slippage", () => {
    for (const far of [97n, 99n, 101n, 103n]) for (const long of [true, false]) {
      const x = p({ mark: far * 1_000_000n }), t = percOrderTerms(x, { ...open, long, mark: x.mark }), quote = percQuoteAt(x, x.feed, { ...open, long });
      expect(t).toEqual({ limit: percWorstPrice(quote, long, 50), expected: quote, behind: false });
      const past = long ? t.limit - x.feed : x.feed - t.limit; // 0.15% of spread and fee, then 0.5%
      expect(past).toBeGreaterThan(640_000n); expect(past).toBeLessThan(660_000n);
    }
  });
  it("never accepts an opening price that is further from the live price than that, even where the older rule did", () => {
    const x = p({ empty: false, mark: 103_000_000n }), t = percOrderTerms(x, { ...open, long: true, mark: x.mark });
    expect(t.behind).toBe(true); expect(t.limit).toBeLessThan(100_700_000n); expect(percWorstPrice(x.mark, true, 50)).toBeGreaterThan(103_000_000n);
    expect(percBehindWords(x)).toBe("The market’s own price is 3% above the live price feed. One update moves it by up to 0.5%.");
  });
  it("makes no exit harder than before", () => {
    let n = 7; const r = (m: number) => (n = (n * 48_271) % 2_147_483_647) % m;
    for (let i = 0; i < 3_000; i++) {
      const mark = BigInt(1_000_000 + r(200_000_000)), x = p({ empty: false, mark, feed: (mark * BigInt(9_300 + r(1_400))) / 10_000n, conf: BigInt(r(90_000)) }), long = !!r(2), slippageBps = [10, 50, 100][r(3)]!;
      const t = percOrderTerms(x, { long, qty: BigInt(1 + r(1_000_000)), pool: { long: !!r(4) === long, size: BigInt(1 + r(4_000_000)) }, reduces: true, mark, slippageBps }), older = percWorstPrice(mark, long, slippageBps);
      expect(long ? t.limit >= older && t.limit >= t.expected! : t.limit <= older && t.limit <= t.expected!).toBe(true);
    }
  });
  it("keeps the older rule where the pool's quote cannot be worked out", () => {
    expect(percOrderTerms(null, { ...open, long: true, mark: 100_000_000n })).toEqual({ limit: 100_500_000n, expected: null, behind: false });
  });
});

describe("reading what decides the quote", () => {
  it("takes it from the market, rules and price accounts of a real run", () => {
    const p = percReadPricing(bytes("market"), bytes("rules"), bytes("feed"))!, m = percReadMarket(bytes("market"))!;
    expect(p).toMatchObject({ mark: m.mark, feed: percReadFeed(bytes("feed"))!.price, empty: false, bandBps: m.imBps - m.mmBps, feeBps: m.feeBps, baseBps: 5n, reduceBps: 5n, skewBps: 2n, impactBps: 5n, confBps: 10_000n });
  });
  it("answers null for a pool that quotes by rules not restated here, and for anything unread", () => {
    for (const at of [170, 172, 174, 264, 266, 268]) { const rules = bytes("rules"); rules[at] = 1; expect(percReadPricing(bytes("market"), rules, bytes("feed"))).toBeNull(); }
    expect(percReadPricing(null, bytes("rules"), bytes("feed"))).toBeNull(); expect(percReadPricing(bytes("market"), null, bytes("feed"))).toBeNull(); expect(percReadPricing(bytes("market"), bytes("rules"), null)).toBeNull();
  });
});
