// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { PERC_SIZES, PERC_SIZES_SHOWN, PERC_VIEWS, percSize, percSizeFold, percSizeLast, percSizeNote, percSizeSaved, percSizeStart, percViewFilled, percViewFirst, percViewPlan, percViewsFor, percViewsSaid, percZoomSize } from "@/lib/perc-sizes";
import { PERC_INTERVALS } from "@/lib/perp-live";

const at = (s: string) => Date.parse(`${s}Z`) / 1000, day = (time: number, open: number, high: number, low: number, close: number, volume: number | null = 1) => ({ time, open, high, low, close, volume });
describe("candle sizes", () => {
  it("are the six that a source is asked for and eight that are made from the next smaller one of them", () => {
    expect(PERC_SIZES.map((s) => s.id)).toEqual(["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "8h", "12h", "1d", "3d", "1w", "month"]);
    const own = PERC_INTERVALS.map((i) => i.id); expect(PERC_SIZES.filter((s) => s.base === s.id).map((s) => s.id)).toEqual(own); expect([...PERC_SIZES_SHOWN]).toEqual(own);
    for (const s of PERC_SIZES) { const b = percSize(s.base).seconds; expect(b).toBeLessThanOrEqual(s.seconds); if (s.id !== "month") expect(s.seconds % b).toBe(0); }
  });
  it("begin where they should in UTC: a week on Monday, a month on its first day, whatever its length", () => {
    expect(percSizeStart(at("2026-12-31T13:47:10"), "2h")).toBe(at("2026-12-31T12:00:00")); expect(percSizeStart(at("2026-12-31T13:47:10"), "8h")).toBe(at("2026-12-31T08:00:00"));
    expect(percSizeStart(at("2027-01-03T23:59:59"), "1w")).toBe(at("2026-12-28T00:00:00")); expect(percSizeStart(at("2027-01-04T00:00:00"), "1w")).toBe(at("2027-01-04T00:00:00"));
    expect(new Date(percSizeStart(at("2024-03-01T00:00:00") - 1, "month") * 1000).toISOString()).toBe("2024-02-01T00:00:00.000Z"); expect(percSizeStart(at("2026-12-31T23:59:59"), "month")).toBe(at("2026-12-01T00:00:00"));
    expect(percSizeStart(3 * 86_400, "3d")).toBe(3 * 86_400); expect(percSizeStart(3 * 86_400 - 1, "3d")).toBe(0);
  });
  it("are made of the first open, the last close, the extremes and all volume, and nothing is made where nothing was", () => {
    const m = at("2026-12-28T00:00:00"), list = [day(m - 86_400, 5, 9, 4, 6), day(m, 6, 7, 5, 6.5, 2), day(m + 86_400, 6.5, 12, 6, 11, 3), day(m + 15 * 86_400, 11, 11, 10, 10, null)];
    expect(percSizeFold(list, "1w")).toEqual([day(m - 7 * 86_400, 5, 9, 4, 6), day(m, 6, 12, 5, 11, 5), day(m + 14 * 86_400, 11, 11, 10, 10, null)]);
    expect(percSizeFold(list, "1d")).toBe(list); expect(percSizeLast(list, "1w")).toEqual(day(m + 14 * 86_400, 11, 11, 10, 10, null)); expect(percSizeLast(list.slice(0, 3), "1w")).toEqual(day(m, 6, 12, 5, 11, 5)); expect(percSizeLast([], "1w")).toBeNull();
    expect(list[1]).toEqual(day(m, 6, 7, 5, 6.5, 2));
  });
  it("remember the last pick on this device and nothing else", () => {
    expect(percSizeSaved()).toBe("15m"); percSizeNote("3d"); expect(percSizeSaved()).toBe("3d"); localStorage.setItem("perc-chart-size-v1", "9y"); expect(percSizeSaved("5m")).toBe("5m");
  });
  afterEach(() => localStorage.clear());
});
describe("time in view", () => {
  const now = at("2026-12-31T12:00:00");
  it("has names of its own, and says in words what a button does", () => {
    expect(PERC_VIEWS.map((v) => v.label)).toEqual(["1D", "5D", "1M", "3M", "6M", "1Y", "5Y", "Max"]); const sizes = PERC_SIZES.map((s) => s.id as string);
    for (const v of PERC_VIEWS) { expect(sizes).not.toContain(v.id); expect(v.words.startsWith(`${v.label}, show `)).toBe(true); }
    expect(PERC_SIZES.some((s) => s.label === ("1M" as string))).toBe(false);
  });
  it("offers nothing longer than the coin's life", () => {
    expect(percViewsFor(now - 40 * 86_400, now).map((v) => v.label)).toEqual(["1D", "5D", "1M", "Max"]); expect(percViewsFor(now - 3600, now).map((v) => v.label)).toEqual(["Max"]); expect(percViewsFor(null, now)).toHaveLength(8);
    expect(percViewsFor(now - 7 * 86_400, now, false, (v) => v.label !== "1D").map((v) => v.label)).toEqual(["5D", "Max"]); expect(percViewsFor(now - 7 * 86_400, now, false, () => false).map((v) => v.label)).toEqual(["Max"]);
    for (const first of [now - 3600, now - 366 * 86_400, at("2013-10-01T00:00:00")]) for (const whole of [true, false]) for (const v of percViewsFor(first, now, whole)) if (v.seconds !== null) expect(now - v.seconds).toBeGreaterThan(first);
  });
  it('says "All" only where a coin\'s first day of trading is shown, and "Max" anywhere else, with the first day shown', () => {
    const last = (first: number | null, whole?: boolean) => { const v = percViewsFor(first, now, whole).at(-1)!; return [v.label, v.words]; }, first = at("2020-09-23T00:00:00");
    expect(last(first)).toEqual(["Max", "Max, show everything back to 23 September 2020"]); expect(last(first, true)).toEqual(["All", "All, show everything since the first day of trading, 23 September 2020"]);
    expect(last(null)).toEqual(["Max", "Max, show everything there is"]); expect(last(null, true)[0]).toBe("Max");
  });
  const view = (label: string) => PERC_VIEWS.find((v) => v.label === label)!, every = (step: number, n: number, end = now) => Array.from({ length: n }, (_, i) => ({ time: end - (n - i) * step }));
  it("offers no range that its candles do not fill: four candles in four days are no last day", () => {
    const day = view("1D"), four = every(86_400, 4), of = (list: { time: number }[], size: (typeof PERC_SIZES)[number]["id"] = "5m", all = true) => percViewFilled(day, list, size, "5m", now, all);
    expect(of(four)).toBe(false); expect(percViewsFor(now - 4.2 * 86_400, now, true, (v) => percViewFilled(v, four, "5m", "5m", now, true)).map((v) => v.label)).toEqual(["All"]);
    expect(of(every(3600, 48))).toBe(true); expect(of(every(4 * 3600, 12))).toBe(false); expect(of([])).toBeNull();
    // A burst in one hour, or a day whose trading stopped four hours ago, is not a day.
    expect(of([...every(300, 40, now - 2 * 86_400), ...every(300, 12)])).toBe(false); expect(of(every(300, 500, now - 4 * 3600))).toBe(false); expect(of(every(300, 500, now - 3600))).toBe(true);
    // Nothing older is known of yet.
    expect(of(every(300, 100), "5m", false)).toBeNull(); expect(of(every(300, 300), "5m", false)).toBe(true);
    // Minutes are counted as the larger candles they will be drawn in.
    expect(percViewFilled(view("5D"), every(60, 6 * 1440), "1m", "30m", now, true)).toBe(true); expect(percViewFilled(day, every(60, 2 * 1440).filter((c) => c.time % 86_400 < 60), "1m", "5m", now, true)).toBe(false);
  });
  it("asks larger candles only for what they can know, and keeps an answer until there is another", () => {
    const day = view("1D"), coarse = (n: number, end = now) => percViewFilled(day, every(86_400, n, end), "1d", "5m", now, true);
    expect(coarse(5)).toBeNull(); expect(coarse(5, now - 2 * 86_400)).toBe(false);
    const said = percViewsSaid(); expect(said("A", day, null)).toBeNull(); expect(said("A", day, false)).toBe(false); expect(said("A", day, null)).toBe(false); expect(said("B", day, null)).toBeNull(); expect(said("B", day, true)).toBe(true); expect(said("B", view("5D"), null)).toBeNull();
  });
  it("names the day of the first price, not the Monday of its week", () => {
    const since = at("2026-12-27T17:00:00"), monday = at("2026-12-21T00:00:00"); expect(percViewFirst(since, monday, "1w", true)).toBe(since); expect(percViewFirst(since, at("2026-12-01T00:00:00"), "month", true)).toBe(since);
    expect(percViewFirst(since, since + 86_400, "5m", false)).toBe(since); expect(percViewFirst(since, since + 86_400, "5m", true)).toBe(since + 86_400); expect(percViewFirst(since, since - 86_400, "5m", false)).toBe(since - 86_400);
    expect(percViewFirst(null, since, "5m", false)).toBeNull(); expect(percViewFirst(null, since, "5m", true)).toBe(since); expect(percViewFirst(since, undefined, "5m", false)).toBe(since);
  });
  it("picks the smallest candles that fit side by side, on a wide screen and on a phone", () => {
    const first = at("2020-08-07T00:00:00"), plan = (room: number) => PERC_VIEWS.map((v) => percViewPlan(v, room, first, now));
    expect(plan(900).map((p) => p.size)).toEqual(["5m", "30m", "2h", "8h", "12h", "1d", "1w", "1w"]);
    for (const room of [900, 300, 150]) for (const p of plan(room)) { expect(p.bars).toBeLessThanOrEqual(Math.min(room, 400) + 1); expect(p.from).toBeGreaterThanOrEqual(first); }
    expect(plan(900)[7]!.from).toBe(first);
  });
});
describe("zooming out past the narrowest candles", () => {
  it("goes on with the next larger size and the same time in view, as often as it takes, and back to the picked one", () => {
    const o = { least: 2, finest: "15m" as const }; expect(percZoomSize("15m", 2, o)).toEqual({ size: "15m", each: 2 }); expect(percZoomSize("15m", 1.9, o)).toEqual({ size: "30m", each: 3.8 }); expect(percZoomSize("15m", 0.1, o).size).toBe("8h");
    let at: { size: (typeof PERC_SIZES)[number]["id"]; each: number } = { size: "15m", each: 7 }; const seen = new Set<string>(), perSecond = () => at.each / percSize(at.size).seconds;
    for (let i = 0; i < 80; i++) { const want = perSecond() * 0.9; at = percZoomSize(at.size, at.each * 0.9, o); seen.add(at.size); expect(perSecond()).toBeCloseTo(want, 12); if (at.size !== "month") expect(at.each).toBeGreaterThanOrEqual(2); }
    expect([...seen]).toEqual(PERC_SIZES.slice(3).map((s) => s.id)); for (let i = 0; i < 120; i++) at = percZoomSize(at.size, at.each * 1.1, o); expect(at.size).toBe("15m");
  });
  it("does not flicker between two sizes, and brings no smaller one that does not reach so far back", () => {
    const o = { least: 2, finest: "15m" as const }; expect(percZoomSize("30m", 4.2, o).size).toBe("30m"); expect(percZoomSize("30m", 5, o)).toEqual({ size: "15m", each: 2.5 }); expect(percZoomSize("30m", 30, { ...o, may: () => false }).size).toBe("30m"); expect(percZoomSize("5m", 30, o).size).toBe("5m");
  });
});
