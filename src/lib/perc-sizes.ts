import type { PercCandle, PercInterval } from "./perp-live";

/**
 * What a visitor may pick on a chart: how much time one candle holds (a size) and how much time is in view (a range).
 * They are two lists with their own names, so that a candle of a month and a view of a month can never be taken for each
 * other. Pure. Six sizes are asked for at a source (`base`); every other one is made here from the next smaller of them.
 */
export const PERC_SIZES = [
  { id: "1m", label: "1m", long: "1 minute", base: "1m", seconds: 60 }, { id: "3m", label: "3m", long: "3 minutes", base: "1m", seconds: 180 },
  { id: "5m", label: "5m", long: "5 minutes", base: "5m", seconds: 300 }, { id: "15m", label: "15m", long: "15 minutes", base: "15m", seconds: 900 },
  { id: "30m", label: "30m", long: "30 minutes", base: "15m", seconds: 1800 }, { id: "1h", label: "1H", long: "1 hour", base: "1h", seconds: 3600 },
  { id: "2h", label: "2H", long: "2 hours", base: "1h", seconds: 7200 }, { id: "4h", label: "4H", long: "4 hours", base: "4h", seconds: 14_400 },
  { id: "8h", label: "8H", long: "8 hours", base: "4h", seconds: 28_800 }, { id: "12h", label: "12H", long: "12 hours", base: "4h", seconds: 43_200 },
  { id: "1d", label: "1D", long: "1 day", base: "1d", seconds: 86_400 }, { id: "3d", label: "3D", long: "3 days", base: "1d", seconds: 259_200 },
  { id: "1w", label: "1W", long: "1 week", base: "1d", seconds: 604_800 },
  // A calendar month has no fixed length: its seconds here only say about how many fit into a stretch of time.
  { id: "month", label: "1 month", long: "1 month", base: "1d", seconds: 2_629_746 },
] as const satisfies readonly { id: string; label: string; long: string; base: PercInterval; seconds: number }[];
export type PercSize = (typeof PERC_SIZES)[number];
export type PercSizeId = PercSize["id"];
export const percSize = (id: PercSizeId): PercSize => PERC_SIZES.find((s) => s.id === id)!;
/** The sizes that stand in the row; the others are in the small menu beside them. */
export const PERC_SIZES_SHOWN: readonly PercSizeId[] = ["1m", "5m", "15m", "1h", "4h", "1d"];

/** 1 January 1970 was a Thursday; the first Monday came four days later. */
const DAY = 86_400, MONDAY = 4 * DAY;
/** When the candle begins that holds this second. Everything in UTC: weeks begin on Monday, months on their first day, and three days are counted from 1 January 1970. */
export function percSizeStart(time: number, id: PercSizeId): number {
  if (id === "month") { const d = new Date(time * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000; }
  const { seconds } = percSize(id), from = id === "1w" ? MONDAY : 0;
  return Math.floor((time - from) / seconds) * seconds + from;
}
/** Candles of the base size as candles of this one: the first open, the last close, the highest high, the lowest low, all volume. A stretch without candles gets none. */
export function percSizeFold<C extends Omit<PercCandle, "volume"> & { volume: number | null }>(list: readonly C[], id: PercSizeId): C[] {
  if (percSize(id).base === id) return list as C[];
  const out: C[] = []; let open: C | undefined;
  for (const c of list) {
    const time = percSizeStart(c.time, id);
    if (!open || open.time !== time) out.push(open = { ...c, time });
    else { open.high = Math.max(open.high, c.high); open.low = Math.min(open.low, c.low); open.close = c.close; open.volume = open.volume === null && c.volume === null ? null : (open.volume ?? 0) + (c.volume ?? 0); }
  }
  return out;
}
/**
 * The candles for a chart that is zoomed by hand to `each` pixels a candle. Below `least` pixels they would run into each
 * other: then the next larger size takes over, with the same stretch of time in view, as often as it takes. Back in, the
 * smaller ones return as soon as they have a little more room than that, down to `finest`, the size the visitor chose, and
 * only where `may` says that there are any.
 */
export function percZoomSize(size: PercSizeId, each: number, o: { least: number; finest: PercSizeId; may?: (id: PercSizeId) => boolean }): { size: PercSizeId; each: number } {
  let i = PERC_SIZES.findIndex((s) => s.id === size); const finest = PERC_SIZES.findIndex((s) => s.id === o.finest), least = o.least - 1e-9;
  while (each < least && i < PERC_SIZES.length - 1) { each *= PERC_SIZES[i + 1]!.seconds / PERC_SIZES[i]!.seconds; i += 1; }
  for (; i > finest; i -= 1) { const next = (each * PERC_SIZES[i - 1]!.seconds) / PERC_SIZES[i]!.seconds; if (next < least * 1.25 || (o.may && !o.may(PERC_SIZES[i - 1]!.id))) break; each = next; }
  return { size: PERC_SIZES[i]!.id, each };
}
/** The newest candle of this size, after the base list's own newest one changed. */
export function percSizeLast<C extends Omit<PercCandle, "volume"> & { volume: number | null }>(list: readonly C[], id: PercSizeId): C | null {
  const end = list[list.length - 1]; if (!end) return null;
  const from = percSizeStart(end.time, id); let i = list.length - 1;
  while (i > 0 && list[i - 1]!.time >= from) i -= 1;
  return percSizeFold(list.slice(i), id)[0]!;
}

/** Where the trading screen keeps a picture of its chart for the next visit. */
export const PERC_CHART_PICTURE = "perc-chart-v1";
const KEY = "perc-chart-size-v1", FIRST: PercSizeId = "15m";
/** The size this visitor picked last on this device, or the one everybody starts with. */
export function percSizeSaved(first: PercSizeId = FIRST): PercSizeId { try { const was = window.localStorage.getItem(KEY); return PERC_SIZES.find((s) => s.id === was)?.id ?? first; } catch { return first; } }
export function percSizeNote(id: PercSizeId): void { try { if (percSizeSaved() !== id) window.localStorage.removeItem(PERC_CHART_PICTURE); /* it shows the size before */ window.localStorage.setItem(KEY, id); } catch { /* it lasts as long as the page */ } }

/** How much time is in view, up to now. The words say what a button does, for "1M" alone could be a candle. The last one is completed by `percViewsFor`: what it shows depends on the coin. */
export const PERC_VIEWS = [
  { id: "view-1d", label: "1D", words: "1D, show the last day", seconds: DAY }, { id: "view-5d", label: "5D", words: "5D, show the last 5 days", seconds: 5 * DAY },
  { id: "view-1mo", label: "1M", words: "1M, show the last month", seconds: 30 * DAY }, { id: "view-3mo", label: "3M", words: "3M, show the last 3 months", seconds: 91 * DAY },
  { id: "view-6mo", label: "6M", words: "6M, show the last 6 months", seconds: 182 * DAY }, { id: "view-1y", label: "1Y", words: "1Y, show the last year", seconds: 365 * DAY },
  { id: "view-5y", label: "5Y", words: "5Y, show the last 5 years", seconds: 1826 * DAY }, { id: "view-all", label: "Max", words: "Max, show everything there is", seconds: null },
] as const;
export type PercViewId = (typeof PERC_VIEWS)[number]["id"];
export type PercView = { id: PercViewId; label: string; words: string; seconds: number | null };
/** A day as a button names it: 23 September 2020. */
export const percDayWords = (time: number): string => new Date(time * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/**
 * The ranges a chart offers whose first price is from `first`: none that is longer than what it can show. The last one
 * shows everything there is. It is called "All" only where that begins on the coin's first day of trading (`whole`);
 * anywhere else the coin is older than its chart, so it is called "Max". Either way its words name the first day shown.
 * A range whose candles do not fill it (`filled` says false) is not offered either. Without a known beginning all of
 * them, for a chart that is still being read.
 */
export const percViewsFor = (first: number | null, now: number, whole = false, filled: (v: PercView) => boolean | null = () => null): readonly PercView[] => PERC_VIEWS.filter((v) => v.seconds === null || ((first === null || v.seconds < now - first) && filled(v) !== false)).map((v): PercView =>
  v.seconds !== null || first === null ? v : whole ? { ...v, label: "All", words: `All, show everything since the first day of trading, ${percDayWords(first)}` } : { ...v, words: `Max, show everything back to ${percDayWords(first)}` });
/** A range needs so many candles, over at least this part of its time: a last day in which hardly anybody traded is no day to look at. */
const FILLED = { candles: 8, time: 0.9 };
/**
 * Whether these candles of the size `size`, oldest first, fill a range up to now when it is drawn in candles of `plan`.
 * Null where they cannot say: they are larger than those, or begin after it although older ones may come (`all` is false).
 */
export function percViewFilled(v: PercView, list: readonly { time: number }[], size: PercSizeId, plan: PercSizeId, now: number, all: boolean): boolean | null {
  const end = list[list.length - 1]; if (v.seconds === null || !end) return null;
  const from = now - v.seconds, span = percSize(size).seconds, small = span <= percSize(plan).seconds; if (!all && list[0]!.time > from) return null;
  let i = 0; for (let k = list.length; i < k; ) { const mid = (i + k) >> 1; if (list[mid]!.time + span > from) k = mid; else i = mid + 1; }
  if (i === list.length || Math.min(now, end.time + span) - Math.max(from, list[i]!.time) < v.seconds * FILLED.time) return false;
  if (!small) return null;
  let n = 0; for (let was = NaN; i < list.length && n < FILLED.candles; i += 1) { const at = percSizeStart(list[i]!.time, plan); if (at !== was) { n += 1; was = at; } }
  return n >= FILLED.candles;
}
/** What the candles of a coin have said about its ranges. An answer stays while those on screen cannot give one. */
export function percViewsSaid(): (of: string, v: PercView, now: boolean | null) => boolean | null {
  let whose = ""; const said = new Map<PercViewId, boolean>();
  return (of, v, now) => { if (of !== whose) { whose = of; said.clear(); } if (now !== null) said.set(v.id, now); return said.get(v.id) ?? null; };
}
/** The first moment a chart shows: the one expected (`since`), unless its own first candle (`head`) is older, or everything there is (`ended`) begins later. A candle of a week begins before the first price in it. */
export const percViewFirst = (since: number | null, head: number | undefined, size: PercSizeId, ended: boolean): number | null =>
  head === undefined || (since === null ? !ended : head === percSizeStart(since, size) || (head > since && !ended)) ? since : head;
/** What such a range shows: from when, in the smallest candles of which at most `room` are needed, and how many of them. */
export function percViewPlan(view: PercView, room: number, first: number | null, now: number): { size: PercSizeId; from: number; bars: number } {
  const from = Math.max(view.seconds === null ? first ?? now - 1826 * DAY : now - view.seconds, first ?? 0), most = Math.max(24, Math.min(room, 400));
  const size = PERC_SIZES.find((s) => (now - from) / s.seconds + 1 <= most) ?? PERC_SIZES[PERC_SIZES.length - 1]!;
  return { size: size.id, from, bars: Math.ceil((now - from) / size.seconds) + 1 };
}
