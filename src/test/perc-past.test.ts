import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERC_PAGE, percPageAllowed, percPageOf, percPageShared, percPageUrl } from "@/lib/perc-candles";
import { PERC_PAST, PERC_PAST_EARLY, PERC_PAST_WHOLE, percPastParts, percPastRead } from "@/lib/perc-past-file";
import type { PercCandle, PercInterval } from "@/lib/perp-live";

const DAY = 86_400, coins = Object.keys(PERC_PAST.first), STEP = { "15m": 900, "1h": 3600, "4h": 14_400, "1d": DAY } as const, BASES = ["15m", "1h", "4h", "1d"] as const;
/** Writes candles the way the site's files hold them. The real files are not in this repository. */
function pack(list: readonly PercCandle[], step: number, sized = 0): Uint8Array {
  const out: number[] = [], put = (n: number) => { for (; n > 127; n = Math.floor(n / 128)) out.push((n % 128) + 128); out.push(n); }, signed = (n: number) => put(n < 0 ? -2 * n - 1 : 2 * n), whole = (n: number) => Math.round(n * 100);
  const cents = list.map((c) => ({ o: whole(c.open), h: whole(c.high), l: whole(c.low), c: whole(c.close) }));
  for (const n of [1, list.length, step, 2, sized, list[0]!.time]) put(n);
  list.forEach((c, i) => put(i ? (c.time - list[i - 1]!.time) / step - 1 : 0)); cents.forEach((c, i) => signed(c.o - (i ? cents[i - 1]!.c : 0))); cents.forEach((c) => signed(c.c - c.o));
  cents.forEach((c) => put(c.h - Math.max(c.o, c.c))); cents.forEach((c) => put(Math.min(c.o, c.c) - c.l)); list.slice(sized).forEach((c) => put(c.volume)); list.slice(sized).forEach(() => signed(0));
  return Uint8Array.from(out);
}
/** A file as the site would answer it: one candle for every step of its stretch. */
function file(url: string): Uint8Array {
  for (const coin of coins) for (const base of BASES) for (const p of percPastParts(coin, base)) if (p.url === url) {
    const step = STEP[base], from = Math.ceil(p.from / step) * step; return pack(Array.from({ length: Math.ceil((p.to - from) / step) }, (_, i) => ({ time: from + i * step, open: 1, high: 2, low: 0.5, close: 1.5, volume: 3 })), step);
  }
  throw new Error(`no such file: ${url}`);
}

describe("the files of long past candles", () => {
  it("follow each other without a gap, from the first day to where the site's pages go on", () => {
    for (const coin of coins) for (const base of BASES) {
      const parts = percPastParts(coin, base); expect(parts.length).toBeGreaterThan(0); parts.forEach((p, i) => { expect(p.to).toBeGreaterThan(p.from); if (i) expect(p.from).toBe(parts[i - 1]!.to); });
      expect(parts.at(-1)!.to).toBe(PERC_PAST.until); expect(parts[0]!.from).toBe(base === "15m" ? PERC_PAST.quarters : (base === "1d" && PERC_PAST_EARLY[coin]) || PERC_PAST.first[coin]);
    }
    expect(percPastParts("SOL", "1m")).toEqual([]); expect(percPastParts("NOPE", "1d")).toEqual([]);
  });
  it("give back exactly the candles that were written, and a time without trades stays empty", () => {
    const list: PercCandle[] = [{ time: 6000, open: 10.25, high: 12, low: 9.5, close: 11, volume: 0 }, { time: 6060, open: 11, high: 11, low: 3.01, close: 4, volume: 700 }, { time: 6300, open: 4.5, high: 200.75, low: 4.5, close: 200, volume: 12 }];
    expect(percPastRead(pack(list, 60, 1))).toEqual(list);
  });
  it("anything else is no file of candles", () => { for (const b of [[], [1], [2, 1, 60, 0, 0, 5], [1, 1, 60, 0, 0, 5, 0, 2, 0, 0], [1, 1, 0, 0, 1, 5, 0, 20, 0, 0, 0]]) expect(percPastRead(new Uint8Array(b))).toBeNull(); expect(percPastRead(new Uint8Array([1, 1, 60, 0, 1, 60, 0, 20, 2, 1, 1]))).toEqual([{ time: 60, open: 10, high: 12, low: 9, close: 11, volume: 0 }]); });
});

describe("the first day of a chart", () => {
  const now = Date.parse("2026-12-31T12:00:00Z") / 1000, old = now - 400 * DAY;
  it("is the day on which the coin's first daily candle stands, and only a coin whose trading began then may say all", async () => {
    const { percPastFirst, percPastReach, percPastWhole } = await import("@/lib/perc-past");
    for (const c of coins) { expect(percPastFirst(c)).toBe(percPastParts(c, "1d")[0]!.from); expect(percPastReach(c, "1d", now)).toBe(percPastFirst(c)); expect(percPastReach(c, "4h", now)).toBeLessThanOrEqual(PERC_PAST.first[c]!); }
    expect(PERC_PAST_WHOLE).toEqual(["HYPE"]); expect(percPastFirst("HYPE")).toBe(Date.UTC(2024, 10, 29) / 1000); expect(coins.filter(percPastWhole)).toEqual(["HYPE"]); expect(percPastWhole("coin", now)).toBe(true); expect(percPastFirst("coin", now)).toBe(Date.UTC(2026, 11, 27, 17) / 1000); expect(percPastFirst("NOPE")).toBeNull();
    expect(Object.keys(PERC_PAST_EARLY)).toEqual(["HYPE"]); for (const c of coins) if (c !== "HYPE") expect(percPastFirst(c)).toBe(PERC_PAST.first[c]);
  });
  it("of the PERC coin is its first day only for as long as its source goes back to it", async () => {
    const { percPastFirst, percPastReach, percPastWhole, percPoolSince } = await import("@/lib/perc-past"), { PERC_COIN_POOL } = await import("@/lib/perc-coin"), born = Date.UTC(2026, 11, 27, 17) / 1000;
    for (const [day, whole] of [["2026-12-31", true], ["2027-06-25", true], ["2027-06-26", false], ["2027-07-15", false]] as const) {
      const at = Date.parse(`${day}T12:00:00Z`) / 1000, first = whole ? born : at - 180 * DAY; expect(percPastWhole("coin", at)).toBe(whole); expect(percPastFirst("coin", at)).toBe(first); expect(percPastReach("coin", "1h", at)).toBe(first); expect(percPoolSince(PERC_COIN_POOL, at)).toEqual({ first, whole });
    }
  });
  it("is where the files end in a browser that cannot unpack them, and then nobody says all", async () => {
    const { percPastFirst, percPastWhole } = await import("@/lib/perc-past"); vi.stubGlobal("DecompressionStream", undefined);
    try { expect(percPastFirst("BTC")).toBe(PERC_PAST.until); expect(percPastWhole("HYPE")).toBe(false); expect(percPastWhole("coin", now)).toBe(true); } finally { vi.unstubAllGlobals(); }
  });
  it("of a pool is the day it opened, which is the coin's own only if it opened with the coin", async () => {
    const { percPoolSince } = await import("@/lib/perc-past"), born = now - 3 * DAY;
    expect(percPoolSince("P", now, born, born - 60)).toEqual({ first: born, whole: true }); expect(percPoolSince("P", now, born, born - 2 * DAY)).toEqual({ first: born, whole: false }); expect(percPoolSince("P", now, born)).toEqual({ first: born, whole: false });
    // A pool that was there before PERC's own record of the launch says nothing about the coin's first day.
    expect(percPoolSince("P", now, born, born + DAY)).toEqual({ first: born, whole: false });
    // An older pool is shown as far back as its source goes, which is less than the six months of a button.
    for (const b of [old, null]) { const s = percPoolSince("P", now, b, old); expect(s.whole).toBe(false); expect(now - s.first).toBe(180 * DAY); }
  });
});
describe("pages of older candles", () => {
  const now = Date.parse("2026-12-31T12:00:00Z");
  it("are the same for everybody, reach as far back as each size may, and are kept long only once they are over", () => {
    const p = percPageOf(now / 1000, "1h"); expect(percPageUrl("SOL", "1h", p)).toBe(`/api/perc-candles?coin=SOL&interval=1h&page=${p}`); expect(p * PERC_PAGE * 3_600_000).toBeLessThanOrEqual(now);
    expect([p + 1, p, p - 30, -1, 0, 1.5].map((n) => percPageAllowed("1h", n, now))).toEqual([false, true, true, false, false, false]);
    const back = (i: PercInterval, days: number) => percPageAllowed(i, percPageOf(now / 1000 - days * DAY, i), now); expect([back("1m", 13), back("1m", 16), back("5m", 59), back("5m", 63)]).toEqual([true, false, true, false]);
    expect(percPageShared(false, true)).toContain("max-age=30"); expect(percPageShared(true, true)).toContain("s-maxage=2592000"); expect(percPageShared(true, false)).toContain("max-age=3600");
  });
});

describe("what a chart shows before its first candle", () => {
  let asked: string[], answer: (url: string) => unknown, percPast: typeof import("@/lib/perc-past").percPast;
  const c = (time: number, close = 10): PercCandle => ({ time, open: close, high: close, low: close, close, volume: 1 });
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] }); vi.setSystemTime(new Date("2026-12-31T12:00:00Z")); vi.resetModules(); asked = [];
    answer = (url) => { const q = new URL(url, "http://x").searchParams, step = { "1m": 60, "1h": 3600, "1d": DAY }[q.get("interval") as "1h"]!, from = Number(q.get("page")) * PERC_PAGE * step; return { rows: Array.from({ length: PERC_PAGE }, (_, i) => [from + i * step, 1, 2, 1, 2, 3]).filter((r) => r[0]! * 1000 < Date.now()) }; };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { asked.push(url); if (url.startsWith("/past/")) { const b = gzipSync(file(url)); return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; } const got = answer(url); return got ? { ok: true, json: async () => got } : { ok: false, status: 503 }; }));
    ({ percPast } = await import("@/lib/perc-past"));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const now = Date.parse("2026-12-31T12:00:00Z") / 1000, recent = (step: number, n = 300) => Array.from({ length: n }, (_, i) => c(now - (n - 1 - i) * step));
  it("asks nothing before somebody looks back, then one piece at a time down to the first day, and there it ends", async () => {
    const p = percPast("SOL", "1h"), list = recent(3600); expect(p.under(list)).toEqual([]); expect(asked).toEqual([]);
    const two = [p.more(), p.more()]; expect(await Promise.all(two)).toEqual([true, false]); expect(asked).toHaveLength(1);
    for (let i = 0; i < 20 && !p.ended(); i += 1) await p.more();
    const older = p.under(list), times = [...older, ...list].map((x) => x.time); expect(p.ended()).toBe(true); expect(times[0]).toBe(PERC_PAST.first["SOL"]);
    expect(times.every((t, i) => !i || t > times[i - 1]!)).toBe(true); expect(asked.filter((u) => u.startsWith("/past/"))).toEqual(percPastParts("SOL", "1h").map((x) => x.url).reverse());
    expect(asked.join(" ")).not.toMatch(/https?:/); const n = asked.length; const again = percPast("SOL", "1h"); again.under(list); while (!again.ended()) await again.more(); expect(asked).toHaveLength(n);
  });
  it("asks for a coin's first days only when somebody looks that far back, and says when an answer did not come", async () => {
    const p = percPast("HYPE", "1d"), list = recent(DAY, 2).map((x) => ({ ...x, time: Math.floor(x.time / DAY) * DAY })), early = () => asked.filter((u) => u.includes("early")); p.under(list);
    while (!p.reaches(PERC_PAST.first["HYPE"]!)) await p.more(); expect(p.failed()).toBe(false); expect(asked.some((u) => u.endsWith("HYPE-1d-all.bin"))).toBe(true); expect(early()).toEqual([]); expect(p.ended()).toBe(false);
    while (!p.ended()) await p.more(); expect(early()).toEqual(["/past/1/HYPE-1d-early.bin"]); expect(p.under(list)[0]!.time).toBe(PERC_PAST_EARLY["HYPE"]);
  });
  it("a size without files ends where its pages do", async () => {
    const p = percPast("SOL", "1m"), list = recent(60); p.under(list); for (let i = 0; i < 80 && !p.ended(); i += 1) await p.more();
    expect(p.ended()).toBe(true); const days = (now - p.under(list)[0]!.time) / DAY; expect(days).toBeGreaterThan(14); expect(days).toBeLessThan(14.6);
  });
  it("keeps what the stream had when a newer list begins later, and leaves no hole after a long sleep", async () => {
    const p = percPast("SOL", "1m"), list = recent(60); p.under(list); const moved = [...list.slice(100), c(now + 60)]; expect(p.under(moved, list).map((x) => x.time)).toEqual(list.slice(0, 100).map((x) => x.time));
    vi.setSystemTime(new Date((now + 40_000) * 1000)); const late = recent(60).map((x) => ({ ...x, time: x.time + 40_000 - 40 })); expect(p.under(late, moved).length).toBeGreaterThan(290); expect(p.gap()).toBe(true); for (let i = 0; i < 9 && p.gap(); i += 1) await p.more(); expect(p.gap()).toBe(false); const t = [...p.under(late), ...late].map((x) => x.time); expect(t.length).toBeGreaterThan(300); expect(t.every((x, i) => !i || x - t[i - 1]! <= 60)).toBe(true);
  });
  it.each([3, 6, 700])("takes %i missing minutes right before the newest candles for what they are, and asks for no page twice", async (missing) => {
    const list = recent(60), quiet = list[0]!.time, was = answer; answer = (url) => { const got = was(url) as { rows: number[][] }; return { rows: got.rows.filter((r) => r[0]! >= quiet || r[0]! < quiet - missing * 60) }; };
    const p = percPast("SOL", "1m"); let turns = 0, n = 0;
    // As the chart does it: the list is put on top again after every piece.
    for (; turns < 200 && !p.ended(); turns += 1) { const older = p.under(list, list); expect(older.length).toBeGreaterThanOrEqual(n); n = older.length; await p.more(); vi.setSystemTime(Date.now() + 5_000); }
    expect(p.ended()).toBe(true); expect(turns).toBeLessThan(60); expect(new Set(asked).size).toBe(asked.length); expect(p.under(list).every((x, i, l) => !i || x.time > l[i - 1]!.time)).toBe(true);
  });
  it("fills the hole of a sleep that began right after somebody looked back, although the page was read before it was full", async () => {
    // A moment at which the page has just begun: it holds the newest candles, and the sleep ends inside the same one.
    const at = Math.ceil(now / 30_000) * 30_000 + 330 * 60; vi.setSystemTime(at * 1000); const upTo = (end: number) => Array.from({ length: 300 }, (_, i) => c(end - (299 - i) * 60)), list = upTo(at), p = percPast("SOL", "1m"); p.under(list); await p.more(); const n = asked.length;
    const woke = at + 5.2 * 3600; vi.setSystemTime(woke * 1000); const late = upTo(woke); p.under(late, list); expect(p.gap()).toBe(true); for (let i = 0; i < 12 && p.gap(); i += 1) { await p.more(); p.under(late, late); vi.setSystemTime(Date.now() + 5_000); }
    expect(p.gap()).toBe(false); expect(asked.length).toBeGreaterThan(n); const t = [...p.under(late), ...late].map((x) => x.time); expect(t.every((x, i) => !i || x - t[i - 1]! === 60)).toBe(true); expect(t[0]).toBeLessThan(list[0]!.time);
  });
  it("fills both holes of two sleeps that lie in one page", async () => {
    const at = Math.ceil(now / 30_000) * 30_000 + 100 * 60, upTo = (end: number) => Array.from({ length: 300 }, (_, i) => c(end - (299 - i) * 60)), a = upTo(at), b = upTo(at + 306 * 60), d = upTo(at + 612 * 60), p = percPast("SOL", "1m");
    vi.setSystemTime((at + 612 * 60) * 1000); p.under(a); p.under(b, a); p.under(d, b); expect(p.gap()).toBe(true); for (let i = 0; i < 12 && p.gap(); i += 1) { await p.more(); p.under(d, d); vi.setSystemTime(Date.now() + 5_000); }
    const t = [...p.under(d), ...d].map((x) => x.time); expect(p.gap()).toBe(false); expect(t[0]).toBeLessThanOrEqual(a[0]!.time); expect(t.filter((x, i) => i && x - t[i - 1]! !== 60)).toEqual([]);
  });
  it("loses none of the candles that slide out of the newest list", async () => {
    const p = percPast("SOL", "1m"); let list = recent(60); p.under(list); await p.more(); const from = p.under(list)[0]!.time;
    for (let k = 1; k <= 90; k += 1) { const next = [...list.slice(1), c(now + k * 60)]; p.under(next, list); list = next; } const t = [...p.under(list), ...list].map((x) => x.time);
    expect(t[0]).toBe(from); expect(p.gap()).toBe(false); expect(t.every((x, i) => !i || x - t[i - 1]! === 60)).toBe(true);
  });
  it("does not take a page without candles for the beginning while the coin was traded, asks again later and past the browser's own copy", async () => {
    const p = percPast("SOL", "1m"), was = answer; p.under(recent(60)); answer = () => ({ rows: [] }); expect(await p.more()).toBe(false); expect(p.ended()).toBe(false); expect(p.wait()).toBeGreaterThan(0); expect(await p.more()).toBe(false); expect(asked).toHaveLength(1);
    vi.setSystemTime(Date.now() + p.wait()); expect(await p.more()).toBe(false); const second = p.wait(); expect(second).toBeGreaterThan(3_100);
    answer = was; vi.setSystemTime(Date.now() + second); expect(await p.more()).toBe(true); expect(vi.mocked(fetch).mock.calls.at(-1)![1]).toMatchObject({ cache: "reload" }); expect(p.under(recent(60)).length).toBeGreaterThan(0);
  });
  it("tries again when nothing answered, and does not call that the beginning", async () => {
    const was = answer; answer = () => null; const p = percPast("SOL", "1m"); p.under(recent(60)); expect(await p.more()).toBe(false); expect(p.ended()).toBe(false); expect(await p.more()).toBe(false); expect(asked).toHaveLength(1);
    answer = was; vi.setSystemTime(Date.now() + 3_100); expect(await p.more()).toBe(true);
  });
});
