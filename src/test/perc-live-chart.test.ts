import { describe, expect, it } from "vitest";
import { percAgeText, percBarsDiff, percBarsLive, percClock, percDecimals, percFresh, percFreshText, percPriceText, percRangeSpan, percRangesFor, percRangeView, percRetryWait, percSpotsAdd, percSpotsSettled, percSpotsThin, percTickFits, PERC_HISTORY_LAG, type PercBar, type PercSpot } from "@/lib/perc-live-chart";

const bar = (time: number, open: number, high: number, low: number, close: number, volume: number | null = 10): PercBar => ({ time, open, high, low, close, volume });
const T = 1_700_000_040; // a whole minute
const ms = (s: number) => (T + s) * 1000, running = [{ from: ms(-600), to: Infinity }];

describe("trades laid over a candle history", () => {
  const history = [bar(T - 60, 1, 1, 1, 1), bar(T, 1, 1.2, 0.9, 1.1)];
  it("moves the newest candle and opens the next one at the last close", () => {
    const out = percBarsLive(history, [{ price: 1.3, at: ms(30), usd: 5 }, { price: 1.25, at: ms(61), usd: 7 }], 60, running, ms(20));
    expect(out).toHaveLength(3);
    expect(out[1]).toEqual(bar(T, 1, 1.3, 0.9, 1.3, 10));
    expect(out[2]).toEqual(bar(T + 60, 1.3, 1.3, 1.25, 1.25, 7));
  });
  it("gives the same candles whatever order the trades arrive in", () => {
    const spots: PercSpot[] = [{ price: 1.3, at: ms(30), usd: 5 }, { price: 1.05, at: ms(45), usd: 2 }, { price: 1.25, at: ms(61), usd: 7 }, { price: 0.8, at: ms(70), usd: 1 }];
    const right = percBarsLive(history, spots, 60, running, ms(20));
    for (const order of [[3, 1, 0, 2], [2, 3, 1, 0], [1, 0, 3, 2]]) {
      const kept = order.reduce<PercSpot[]>((k, i) => percSpotsAdd(k, spots[i]!), []);
      expect(percBarsLive(history, kept, 60, running, ms(20))).toEqual(right);
    }
    expect(right[1]!.close).toBe(1.05);
  });
  it("puts a late trade in its own candle and never moves the newest close with it", () => {
    const out = percBarsLive([...history, bar(T + 60, 1.1, 1.1, 1.1, 1.1)], [{ price: 2, at: ms(10), usd: 1 }], 60, [], ms(60) + PERC_HISTORY_LAG * 2);
    expect(out[1]).toMatchObject({ high: 2, close: 1.1 }); expect(out[2]).toEqual(bar(T + 60, 1.1, 1.1, 1.1, 1.1));
  });
  it("leaves a gap empty instead of filling it", () => {
    const out = percBarsLive(history, [{ price: 1.4, at: ms(600), usd: 3 }], 60, running, ms(20));
    expect(out.map((b) => b.time)).toEqual([T - 60, T, T + 600]);
  });
  it("trusts the history's close where the connection was down after the last trade it saw", () => {
    const later = ms(60) + PERC_HISTORY_LAG * 2;
    expect(percBarsLive(history, [{ price: 1.3, at: ms(10), usd: 5 }], 60, [{ from: ms(0), to: ms(20) }], later)[1]!.close).toBe(1.1);
    expect(percBarsLive(history, [{ price: 1.3, at: ms(10), usd: 5 }], 60, running, later)[1]!.close).toBe(1.3);
  });
  it("never adds the two volumes together and invents none", () => {
    expect(percBarsLive(history, [{ price: 1.1, at: ms(5), usd: 25 }], 60, running)[1]!.volume).toBe(25);
    expect(percBarsLive(history, [{ price: 1.1, at: ms(5), usd: 4 }], 60, running)[1]!.volume).toBe(10);
    expect(percBarsLive(history, [{ price: 1.1, at: ms(65) }], 60, running)[2]!.volume).toBeNull();
  });
  it("drops unreadable prices and trades from before the history", () => {
    expect(percBarsLive(history, [{ price: NaN, at: ms(5) }, { price: 0, at: ms(5) }, { price: 1, at: NaN }, { price: 9, at: ms(-500) }], 60, running)).toEqual(history);
  });
});

describe("the prices kept from a long visit", () => {
  it("replaces the same instant and keeps order", () => {
    const k = percSpotsAdd(percSpotsAdd([{ price: 1, at: 10 }], { price: 2, at: 10 }), { price: 3, at: 5 });
    expect(k).toEqual([{ price: 3, at: 5 }, { price: 2, at: 10 }]);
  });
  it("keeps a trade's volume when the pool's standing price is read in the same instant, in either order", () => {
    const trade = { price: 100, at: ms(1), usd: 25 }, stands = { price: 106, at: ms(1) }, volume = (list: PercSpot[]) => percBarsLive([], list.reduce<PercSpot[]>((k, s) => percSpotsAdd(k, s), []), 60, [])[0]!.volume;
    expect(volume([trade, stands])).toBe(25); expect(volume([stands, trade])).toBe(25); expect(volume([trade, stands, { ...stands, price: 107 }, { ...trade, usd: 10 }])).toBe(35);
    // Of two standing prices of one instant only the newer one stays, as before.
    expect([trade, stands, { ...stands, price: 107 }].reduce<PercSpot[]>((k, s) => percSpotsAdd(k, s), [])).toEqual([trade, { ...stands, price: 107 }]);
  });
  it("draws no move for a pool that stands within its fee of the last trade", () => {
    expect(percSpotsSettled([{ price: 0.98, at: 1 }, { price: 1.05, at: 2, usd: 3 }, { price: 1.02, at: 3 }, { price: 1.3, at: 4 }], 1).map((s) => s.price)).toEqual([1, 1.05, 1.05, 1.3]);
    expect(percSpotsSettled([{ price: 0.98, at: 1 }], null)[0]!.price).toBe(0.98);
  });
  it("a trade of the next minute does not move the last one's close when old prices are thinned", () => {
    const add = (k: PercSpot[], s: PercSpot) => percSpotsAdd(k, s), first = (k: PercSpot[]) => percBarsLive([], percSpotsSettled(k, null), 60, [])[0];
    const before = [{ price: 100, at: ms(1), usd: 25 }, { price: 102, at: ms(2) }, ...Array.from({ length: 1498 }, (_, i) => ({ price: 100, at: ms(61) + i, usd: 1 }))].reduce(add, [] as PercSpot[]), after = add(before, { price: 100, at: ms(61) + 1498, usd: 1 });
    expect(before.length).toBe(1500); expect(after.length).toBeLessThan(800); expect(first(before)).toMatchObject({ high: 100, close: 100, volume: 25 }); expect(first(after)).toEqual(first(before));
  });
  it("thinning changes no candle where trades and standing prices are mixed", () => {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let round = 0; round < 60; round += 1) {
      let price = 100; const spots: PercSpot[] = Array.from({ length: 400 }, (_, i) => { price *= 1 + (rnd() - 0.5) * 0.06; return rnd() < 0.15 ? { price, at: ms(i) } : { price, at: ms(i), usd: 1 + Math.floor(rnd() * 9) }; });
      for (const whole of [0, 1, 50, 199]) { const thin = percSpotsThin(spots, whole); for (const span of [60, 300]) { expect(percBarsLive([], percSpotsSettled(thin, 99), span, [])).toEqual(percBarsLive([], percSpotsSettled(spots, 99), span, [])); expect(percBarsLive([], thin, span, [])).toEqual(percBarsLive([], spots, span, [])); } }
    }
  });
  it("thins old prices without changing a candle or losing volume", () => {
    const spots = Array.from({ length: 3000 }, (_, i) => ({ price: 100 + Math.sin(i / 7) * 5, at: ms(i), usd: 2 })), thin = percSpotsThin(spots, 200);
    expect(thin.length).toBeLessThan(500);
    const a = percBarsLive([], spots, 60, running), b = percBarsLive([], thin, 60, running);
    expect(b).toEqual(a);
  });
});

describe("what is redrawn", () => {
  const a = [bar(1, 1, 1, 1, 1), bar(2, 1, 1, 1, 1)];
  it("touches only the newest candles while the history stands", () => {
    expect(percBarsDiff(a, [...a])).toEqual({ kind: "none" });
    expect(percBarsDiff(a, [a[0]!, bar(2, 1, 2, 1, 2)])).toEqual({ kind: "tail", from: 1 });
    expect(percBarsDiff(a, [...a, bar(3, 1, 1, 1, 1), bar(4, 1, 1, 1, 1)])).toEqual({ kind: "tail", from: 1 });
  });
  it("redraws everything for a corrected, shorter or longer-ago history", () => {
    expect(percBarsDiff(a, [bar(1, 1, 3, 1, 1), a[1]!])).toEqual({ kind: "all" });
    expect(percBarsDiff(a, [a[0]!])).toEqual({ kind: "all" });
    expect(percBarsDiff(a, [bar(0, 1, 1, 1, 1), ...a])).toEqual({ kind: "all" });
    expect(percBarsDiff([], a)).toEqual({ kind: "all" }); expect(percBarsDiff([], [])).toEqual({ kind: "none" });
  });
});

describe("how a price is written", () => {
  it.each([[48219.516, "48,219.52"], [59.5312, "59.531"], [1.23456, "1.2346"], [0.5, "0.50000"], [0.000112487, "0.00011249"], [0.0000012345, "0.0₅12345"], [0.00000000098765, "0.0₉98765"], [0.00000000000012345, "0.0₁₂12345"]])("%f is %s", (price, text) => expect(percPriceText(price)).toBe(text));
  it("keeps one width along an axis", () => {
    const d = percDecimals(0.00011249); expect(percPriceText(0.0001, d)).toBe("0.00010000"); expect(d).toBe(8);
  });
  it("says nothing for a missing price", () => { expect(percPriceText(NaN)).toBe("—"); expect(percDecimals(0)).toBe(2); });
});

describe("how fresh a price is", () => {
  const now = 1_000_000;
  it("is live only when confirmed lately on an open connection", () => {
    expect(percFresh({ seen: now - 900, link: "open", now }).state).toBe("live");
    expect(percFresh({ seen: now - 10_001, link: "open", now }).state).toBe("delayed");
    expect(percFresh({ seen: null, link: "open", now }).state).toBe("waiting");
  });
  it("an old price is never live, whatever the connection says", () => {
    for (const link of ["open", "connecting", "waiting", "hidden", "timed"] as const) for (const age of [11_000, 60_000, 86_400_000]) expect(percFresh({ seen: now - age, link, now }).state).not.toBe("live");
  });
  it("names the age while it reconnects or reads on a timer", () => {
    expect(percFreshText(percFresh({ seen: now - 12_000, link: "waiting", now }))).toBe("Reconnecting · price 12s old");
    expect(percFreshText(percFresh({ seen: now - 300_000, link: "open", now }))).toBe("Delayed · price 5m old");
    expect(percFreshText(percFresh({ seen: now - 3_000, link: "timed", now }))).toBe("Delayed · read 3s ago");
    expect(percAgeText(7_300_000)).toBe("2h");
  });
  it("corrects a visitor's clock that runs behind, so an old price cannot pass for new", () => {
    const c = percClock(), here = Date.now(); c.note(here + 600_000, here); c.note(here - 5_000, here);
    expect(c.now() - Date.now()).toBeGreaterThan(599_000);
  });
  it("waits longer after each failure, up to a limit, never the same for all", () => {
    expect([1, 2, 3, 4].map((n) => percRetryWait(n, 0.5))).toEqual([1000, 2000, 4000, 8000]);
    expect(percRetryWait(50, 1)).toBe(75_000); expect(percRetryWait(1, 0)).toBe(750);
  });
  it("refuses a price that belongs to another coin of the same ticker", () => {
    expect(percTickFits(59.6, 59.4)).toBe(true); expect(percTickFits(59.6, 0.002)).toBe(false); expect(percTickFits(59.6, null)).toBe(true); for (const own of [100, 50, 0.1, 59.4, 0.00011]) { expect(percTickFits(own * 1.08, own)).toBe(true); expect(percTickFits(own * 0.92, own)).toBe(true); expect(percTickFits(own * 1.0801, own)).toBe(false); expect(percTickFits(own * 0.9199, own)).toBe(false); }
  });
});

describe("what is in view", () => {
  it("picks the smallest candle that keeps a range readable", () => {
    const spans = [60, 300, 900, 3600, 14_400, 86_400];
    expect([3600, 14_400, 86_400, 604_800, Infinity].map((s) => percRangeSpan(s, spans))).toEqual([60, 300, 900, 3600, 86_400]);
  });
  it("ends at the newest candle and does not stretch a few candles", () => {
    const bars = Array.from({ length: 100 }, (_, i) => bar(T + i * 60, 1, 1, 1, 1));
    expect(percRangeView(bars, 3600, 24)).toEqual({ from: 39.5, to: 101.5 });
    expect(percRangeView(bars.slice(0, 3), null, 24)).toEqual({ from: -21.5, to: 4.5 });
    expect(percRangeView([], null, 80)).toBeNull();
  });
  it("never shows a candle from before the range, and offers none that the prices do not reach", () => {
    const bars = Array.from({ length: 100 }, (_, i) => bar(T + i * 300, 1, 1, 1, 1)), end = T + 99 * 300; expect(percRangeView(bars, 3600, 40)).toEqual({ from: 87.5, to: 129.5 }); expect(percRangeView(bars, 86_400, 200)).toEqual({ from: -100.5, to: 101.5 });
    const of = (late: number) => percRangesFor(bars, 300, end + 300 + late).map((r) => r.id); expect(of(0)).toEqual(["1H", "4H", "Max"]); expect(of(600)).toEqual(["4H", "Max"]); expect(of(86_400)).toEqual(["Max"]);
  });
});
