/**
 * The rules of PERC's shared live chart. Pure: no network, no browser. Candles come only from readings and trades that
 * were really received; a late one is put where it belongs, a missing one stays missing, and how old the shown price is
 * is worked out here in one place, so no screen can call an old price live.
 */

import { percDayWords } from "./perc-sizes";

/** A candle; `time` in seconds. `volume` is null when no trade size was read for it: then no volume is drawn or stated. */
export type PercBar = { time: number; open: number; high: number; low: number; close: number; volume: number | null };
/** One received price: when it was true (milliseconds) and, for a real trade, its size in dollars. */
export type PercSpot = { price: number; at: number; usd?: number };
/** A stretch of time (milliseconds) in which every trade was being received; `to` is Infinity while it is still running. */
export type PercCover = { from: number; to: number };

/** The candle history's public source can run this far behind Solana (milliseconds). */
export const PERC_HISTORY_LAG = 180_000;

export const percBucket = (ms: number, span: number) => Math.floor(ms / 1000 / span) * span;

/**
 * A history answer with the trades received since laid over it. A trade belongs to the candle of its own time however
 * late it arrives, so order of arrival never changes the result. The close is the last trade when nothing can have been
 * missed after it (`cover`), or when the history was read (`readAt`) too soon after it to know better; otherwise the
 * history's own close stands. The two volumes both count real trades and
 * both may be partial, so the larger is shown, never their sum. Times without trades get no candle.
 */
export function percBarsLive(history: readonly PercBar[], spots: readonly PercSpot[], span: number, cover: readonly PercCover[], readAt = 0): PercBar[] {
  if (!(span > 0)) return [...history];
  const bars = new Map(history.map((b) => [b.time, b])), first = history[0]?.time ?? -Infinity;
  const groups = new Map<number, PercSpot[]>();
  for (const s of spots) {
    if (!(s.price > 0) || !Number.isFinite(s.price) || !Number.isFinite(s.at)) continue;
    const t = percBucket(s.at, span);
    if (t < first) continue;
    const g = groups.get(t); if (g) g.push(s); else groups.set(t, [s]);
  }
  const times = [...new Set([...bars.keys(), ...groups.keys()])].sort((a, b) => a - b), out: PercBar[] = [];
  for (const time of times) {
    const was = bars.get(time), group = groups.get(time);
    if (!group) { out.push(was!); continue; }
    const own = [...group].sort((a, b) => a.at - b.at), last = own[own.length - 1]!, prices = own.map((s) => s.price), end = (time + span) * 1000;
    const whole = readAt < last.at + PERC_HISTORY_LAG || cover.some((c) => c.from <= last.at && c.to >= end);
    const open = was?.open ?? out[out.length - 1]?.close ?? own[0]!.price, close = !was || whole ? last.price : was.close;
    const sizes = own.filter((s) => s.usd !== undefined), sum = sizes.reduce((n, s) => n + (s.usd ?? 0), 0);
    out.push({ time, open, close, high: Math.max(open, close, was?.high ?? 0, ...prices), low: Math.min(open, close, was?.low ?? Infinity, ...prices), volume: sizes.length ? Math.max(was?.volume ?? 0, sum) : was?.volume ?? null });
  }
  return out;
}

/** Adds a price to the kept ones, in order of its own time. A standing price replaces another one of the same instant, never a trade: a trade carries volume. */
export function percSpotsAdd(kept: PercSpot[], next: PercSpot, max = 1500): PercSpot[] {
  if (!(next.price > 0) || !Number.isFinite(next.at)) return kept;
  const last = kept[kept.length - 1];
  let out: PercSpot[];
  if (!last || next.at > last.at) out = [...kept, next];
  else if (next.at === last.at && next.usd === undefined && last.usd === undefined) out = [...kept.slice(0, -1), next];
  else { let i = kept.length; while (i > 0 && kept[i - 1]!.at > next.at) i -= 1; out = [...kept.slice(0, i), next, ...kept.slice(i)]; }
  return out.length > max ? percSpotsThin(out, Math.floor(max / 2)) : out;
}
/** A pool's fee and rounding: how far its standing price lies from its last trade with nothing having happened. */
export const PERC_STANDING_NEAR = 0.04;
/**
 * A pool read as it stands (no `usd`) says whether its last trade's price still holds: buyers pay a little more than it
 * and sellers get a little less. Within that fee it confirms the last price, so no move is drawn that nobody traded.
 */
export function percSpotsSettled(spots: readonly PercSpot[], close: number | null): PercSpot[] {
  let last = close;
  return spots.map((s) => { const held = s.usd === undefined && last !== null && last > 0 && Math.abs(s.price / last - 1) < PERC_STANDING_NEAR ? { ...s, price: last } : s; last = held.price; return held; });
}
/**
 * Keeps the newest `whole` prices and, of the older ones, each minute's first, highest, lowest and last: no candle of a minute or more changes.
 * Among trades every standing price stays, with the price right before it, because `percSpotsSettled` still has to tell
 * it from a trade and compares it with what came before. There are few of them. The minute's first trade carries its volume.
 */
export function percSpotsThin(spots: PercSpot[], whole: number): PercSpot[] {
  const cut = Math.max(0, spots.length - whole), minutes = new Map<number, PercSpot[]>(), traded = spots.some((s) => s.usd !== undefined);
  for (const s of spots.slice(0, cut)) { const m = Math.floor(s.at / 60_000), g = minutes.get(m); if (g) g.push(s); else minutes.set(m, [s]); }
  const out: PercSpot[] = [];
  for (const g of minutes.values()) {
    // The highest and lowest are looked for among the trades: a standing price may still be settled to another one.
    const real = g.filter((s) => s.usd !== undefined), first = real[0], of = first ? real : g;
    const keep = new Set([g[0]!, of.reduce((a, b) => (b.price > a.price ? b : a)), of.reduce((a, b) => (b.price < a.price ? b : a)), g[g.length - 1]!]);
    if (traded) g.forEach((s, i) => { if (s.usd === undefined) { keep.add(s); if (i > 0) keep.add(g[i - 1]!); } });
    if (first) keep.add(first);
    const usd = g.reduce((n, s) => n + (s.usd ?? 0), 0);
    out.push(...g.filter((s) => keep.has(s)).map((s) => (s.usd === undefined ? s : { ...s, usd: s === first ? usd : 0 })));
  }
  return [...out, ...spots.slice(cut)];
}

const same = (a: PercBar, b: PercBar) => a === b || (a.time === b.time && a.open === b.open && a.high === b.high && a.low === b.low && a.close === b.close && a.volume === b.volume);
/** What must be redrawn to go from `prev` to `next`: nothing, the candles from index `from` on (the newest one and later), or everything. */
export function percBarsDiff(prev: readonly PercBar[], next: readonly PercBar[]): { kind: "none" } | { kind: "tail"; from: number } | { kind: "all" } {
  if (!prev.length || next.length < prev.length) return prev.length || next.length ? { kind: "all" } : { kind: "none" };
  const tail = prev.length - 1;
  for (let i = 0; i < tail; i += 1) if (!same(prev[i]!, next[i]!)) return { kind: "all" };
  if (prev[tail]!.time !== next[tail]!.time) return { kind: "all" };
  return next.length === prev.length && same(prev[tail]!, next[tail]!) ? { kind: "none" } : { kind: "tail", from: tail };
}

// ---------------------------------------------------------------- how a price is written
/** Decimals that give a price about five meaningful digits: 2 for 48,219.52, 3 for 59.531, 8 for 0.00011249. */
export function percDecimals(price: number): number {
  if (!(price > 0) || !Number.isFinite(price)) return 2;
  return Math.max(2, Math.min(18, 4 - Math.floor(Math.log10(price))));
}
const SUB = "₀₁₂₃₄₅₆₇₈₉";
/** A price with a fixed number of decimals. Five or more zeros after the point are written as a small count, 0.0₇1234, so a tiny price still fits its axis. */
export function percPriceText(price: number, decimals = percDecimals(price)): string {
  if (!Number.isFinite(price)) return "—";
  const text = Math.abs(price) >= 1000 ? price.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : price.toFixed(decimals);
  const zeros = /^(-?0\.)(0{5,})(\d+)$/.exec(text);
  return zeros && /[1-9]/.test(zeros[3]!) ? `${zeros[1]}0${[...String(zeros[2]!.length)].map((d) => SUB[Number(d)]).join("")}${zeros[3]}` : text;
}
/** A dollar volume in short form with one rule for every size: 1.24M, 830.5K, 12.40. */
export function percVolumeText(v: number): string {
  const [d, unit] = v >= 1e9 ? [1e9, "B"] : v >= 1e6 ? [1e6, "M"] : v >= 1e3 ? [1e3, "K"] : [1, ""];
  return `${(v / d).toFixed(2)}${unit}`;
}

// ---------------------------------------------------------------- how old a price is
export type PercLink = "connecting" | "open" | "waiting" | "hidden" | "timed";
/** The words for a price: "live" is said only of one confirmed as current within `limit`. */
export type PercFresh = { state: "live" | "reconnecting" | "delayed" | "timed" | "waiting"; age: number | null };
/** A stream's price must have been confirmed within this many milliseconds to be called live. */
export const PERC_LIVE_LIMIT = 10_000;
/**
 * How fresh the shown price is. `seen` is the last moment its source confirmed it as the current one. A connection that
 * is back but silent is not live; nor is a price whose confirmation is older than `limit`, whatever the connection says.
 */
export function percFresh(p: { seen: number | null; link: PercLink; now: number; limit?: number }): PercFresh {
  if (p.seen === null) return { state: "waiting", age: null };
  const age = Math.max(0, p.now - p.seen), limit = p.limit ?? PERC_LIVE_LIMIT;
  if (p.link === "timed") return { state: "timed", age };
  if (age <= limit && p.link === "open") return { state: "live", age };
  // A drop shorter than a few seconds is bridged by the next source; saying so at once would only flicker.
  if (age <= Math.min(4_000, limit)) return { state: "live", age };
  return { state: p.link === "connecting" || p.link === "waiting" ? "reconnecting" : "delayed", age };
}
export function percAgeText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s < 90 ? `${s}s` : s < 5400 ? `${Math.floor(s / 60)}m` : s < 172_800 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86_400)}d`;
}
export function percFreshText(f: PercFresh): string {
  if (f.state === "live") return "Live";
  if (f.state === "waiting" || f.age === null) return "Connecting";
  const age = percAgeText(f.age);
  return f.state === "reconnecting" ? `Reconnecting · price ${age} old` : f.state === "timed" ? `Delayed · read ${age} ago` : `Delayed · price ${age} old`;
}

/** Whether a live price can be this market's coin at all: within 8% of the market's own latest price, when one is known. The edge itself belongs to it on both sides, whatever the last binary digit says. */
export const percTickFits = (tick: number, own: number | null) => tick > 0 && (own === null || !(own > 0) || Math.abs(tick / own - 1) <= 0.08 + 1e-9);

/** How long to wait before trying a connection again after `fails` failures in a row: longer each time, up to `max`, and never the same for every visitor. */
export const percRetryWait = (fails: number, random: number, max = 60_000) => Math.round(Math.min(max, 1000 * 2 ** Math.min(20, Math.max(0, fails - 1))) * (0.75 + 0.5 * Math.min(1, Math.max(0, random))));

/**
 * The visitor's clock may be wrong. A source can never report a time in the future, so when one seems to, this clock is
 * behind by at least that much; without the correction an old price would look fresh on it.
 */
export function percClock() {
  let behind = 0;
  return { note: (sourceMs: number, receivedMs: number) => { if (Number.isFinite(sourceMs)) behind = Math.max(behind, Math.min(sourceMs - receivedMs, 86_400_000)); }, now: () => Date.now() + behind };
}

// ---------------------------------------------------------------- what is in view
export const PERC_RANGES = [
  { id: "1H", seconds: 3600, words: "1H, show the last hour" }, { id: "4H", seconds: 14_400, words: "4H, show the last 4 hours" }, { id: "1D", seconds: 86_400, words: "1D, show the last day" },
  { id: "1W", seconds: 604_800, words: "1W, show the last week" }, { id: "Max", seconds: null, words: "Max, show everything there is" },
] as const;
export type PercRange = (typeof PERC_RANGES)[number]["id"];
export type PercRangeOffer = { id: PercRange; seconds: number | null; words: string };
/** Words for a chart whose older candles were asked for without an answer. */
export const PERC_EARLIER_WORDS = "Earlier candles did not load. Asking again shortly.";
/** The ranges for these candles: none that is longer than they are, or that they fill less than nine tenths of because they stopped a while ago. They are what PERC recorded, never a coin's whole life, so the last one says since when. */
export function percRangesFor(bars: readonly PercBar[], span: number, now = Date.now() / 1000): readonly PercRangeOffer[] {
  const first = bars[0], last = bars[bars.length - 1]; if (!first || !last) return PERC_RANGES;
  return PERC_RANGES.filter((r) => r.seconds === null || (r.seconds < last.time + span - first.time && now - last.time - span < r.seconds / 10)).map((r): PercRangeOffer => (r.seconds === null ? { ...r, words: `Max, show everything back to ${percDayWords(first.time)}` } : r));
}
/** The smallest candle size, of those on offer, that shows `seconds` of time in at most about 170 candles. */
export function percRangeSpan(seconds: number, spans: readonly number[]): number {
  const sorted = [...spans].sort((a, b) => a - b);
  return sorted.find((s) => seconds / s <= 170) ?? sorted[sorted.length - 1]!;
}
/** The first and last candle index to show for a range ending at the newest candle, with room for the next one; `least` candles' room at least. No candle from before the range is ever in it: where there are some, the free room is behind the newest one. */
export function percRangeView(bars: readonly PercBar[], seconds: number | null, least: number): { from: number; to: number } | null {
  const last = bars[bars.length - 1];
  if (!last) return null;
  const start = seconds === null ? 0 : bars.findIndex((b) => b.time > last.time - seconds);
  const from = seconds === null ? 0 : Math.max(0, start);
  // Few candles are not stretched across the whole width: they stand at the right, as wide as usual.
  const room = Math.max(bars.length - from, least);
  return from > 0 ? { from: from - 0.5, to: from + room + 1.5 } : { from: bars.length - room - 0.5, to: bars.length + 1.5 };
}
