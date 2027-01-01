import { percPageAllowed, percPageOf, percPageUrl, percPagesFrom } from "./perc-candles";
import { PERC_COIN_POOL, percCoinCandles, percPoolCandlesUrl } from "./perc-coin";
import { percAskPublic } from "./perc-live-history";
import { PERC_PAST, PERC_PAST_WHOLE, percPastParts, percPastUnpack } from "./perc-past-file";
import { percCandlesList, percIntervalMs, type PercCandle, type PercInterval } from "./perp-live";

/**
 * What a chart shows before its first loaded candle. Nothing here is asked for until somebody looks back; what was once
 * loaded stays with the page, whichever chart or size asks. The end of a coin's past is where the last piece ends: no
 * candle is made up beyond it. For display only: nothing that checks, prices or sends an order may import this file.
 */
type Piece = { from: number; list: PercCandle[] };
const loaded = new Map<string, { at: number; keep: number; list: Promise<PercCandle[]> }>();
/** A piece is fetched once. One that failed may be asked for again; one that was not finished yet is not kept long, counted by the clock, for a timer stands still while a computer sleeps. */
function once(key: string, ask: () => Promise<PercCandle[]>, keep = Infinity): Promise<PercCandle[]> {
  const was = loaded.get(key); if (was && Date.now() - was.at < was.keep) return was.list;
  const mine = { at: Date.now(), keep, list: ask() }; loaded.set(key, mine);
  mine.list.catch(() => { if (loaded.get(key) === mine) loaded.delete(key); });
  return mine.list;
}
/** Pages that came without a candle although the coin was traded then: whatever the browser kept of them is not used again. */
const wrong = new Set<string>();
const get = async (url: string) => { const answer = await fetch(url, { signal: AbortSignal.timeout(12_000), ...(wrong.has(url) ? { cache: "reload" as const } : {}) }); if (!answer.ok) throw new Error(`candles ${answer.status}`); return answer; };
/** Coins with candles before their first file that are asked for in pages: from this day on. */
const EARLIER: Record<string, number> = { HYPE: Date.UTC(2024, 11, 5) / 1000 };
/** The PERC coin's pool opened on 27 December 2026, 17:00. */
const PERC_COIN_FIRST = 1_798_390_800;
/** A browser that cannot unpack a file (before 2023) sees the past end where the files end. */
const unpacks = () => typeof DecompressionStream !== "undefined";
const own = (of: string) => of === "coin" || of === PERC_COIN_POOL;
/** The first day a chart can show of a coin, as far as anybody can know before looking: `of` as for `percPast`. */
export const percPastFirst = (of: string, now = Date.now() / 1000): number | null => (own(of) ? Math.max(PERC_COIN_FIRST, now - POOL_BACK) : !(of in PERC_PAST.first) ? null : unpacks() ? percPastParts(of, "1d")[0]!.from : PERC_PAST.until);
/** That day is the coin's first day of trading: only then may a button say "All". Most coins were traded before there was any price a chart here could show. */
export const percPastWhole = (of: string, now = Date.now() / 1000): boolean => (own(of) ? PERC_COIN_FIRST > now - POOL_BACK : PERC_PAST_WHOLE.includes(of) && unpacks());
/**
 * The same for a coin's pool, when its source says since when the pool is there (`born`) and PERC when the coin was
 * launched (`launched`), both in seconds. The pool's first day is the coin's where both are the same. An older pool is
 * shown no further back than its source goes.
 */
export function percPoolSince(pool: string, now: number, born: number | null = null, launched: number | null = null): { first: number; whole: boolean } {
  if (own(pool)) return { first: percPastFirst(pool, now)!, whole: percPastWhole(pool, now) };
  const end = now - POOL_BACK, day = (t: number) => Math.floor(t / 86_400);
  return born === null || !(born > end) ? { first: end, whole: false } : { first: Math.min(born, now), whole: launched !== null && day(born) === day(launched) };
}
/** From when on a big coin's candles have a volume. Before that prices alone were recorded, and nobody may read a zero there. */
export const percPastSized = (coin: string): number => (coin in EARLIER ? 0 : PERC_PAST.sized);
/** How far back candles of this size can reach at all, whatever is loaded: the small ones do not go back to a coin's first day. */
export function percPastReach(of: string, base: PercInterval, now: number): number {
  if (!(of in PERC_PAST.first)) return own(of) ? percPastFirst(of, now)! : now - POOL_DAYS - 4 * 86_400;
  const file = percPastParts(of, base)[0]?.from;
  return file === undefined ? percPagesFrom(base, now * 1000) / 1000 : base === "15m" ? file : base === "1d" ? percPastFirst(of, now)! : Math.min(EARLIER[of] ?? Infinity, file);
}

/** The piece of a big coin's past that ends at `before`, or null where the past ends. */
async function major(coin: string, base: PercInterval, before: number): Promise<Piece | null> {
  if (!unpacks() && before <= PERC_PAST.until && percPastParts(coin, base).length) return null;
  const parts = percPastParts(coin, base), part = parts.filter((p) => p.from < before).pop();
  if (part && before <= PERC_PAST.until) return { from: part.from, list: await once(part.url, async () => percPastUnpack(await (await get(part.url)).arrayBuffer())) };
  // Younger than the files, or older than a coin's first one: a page of the site.
  if (parts.length && before <= parts[0]!.from && !(before > (EARLIER[coin] ?? Infinity) && base !== "15m")) return null;
  const page = percPageOf(before - 1, base), from = (page * 500 * percIntervalMs(base)) / 1000, open = from + (500 * percIntervalMs(base)) / 1000 > Date.now() / 1000 - 180;
  if (!percPageAllowed(base, page, Date.now())) return null;
  const url = percPageUrl(coin, base, page), list = await once(url, async () => { const { rows } = (await (await get(url)).json()) as { rows?: unknown }; if (!Array.isArray(rows)) throw new Error("no candles"); return percCandlesList(rows.map((r: unknown) => (Array.isArray(r) ? { t: Number(r[0]) * 1000, o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] } : null))); }, open ? 60_000 : Infinity);
  // No candle at all is the beginning only where the coin may not have been traded yet. Anywhere else it is no answer, and it is asked for again later.
  if (!list.length && from + (500 * percIntervalMs(base)) / 1000 > (PERC_PAST.first[coin] ?? 0)) { wrong.add(url); loaded.delete(url); throw new Error("a page without candles"); }
  if (!list.length) return null;
  wrong.delete(url);
  // Where the files begin they are the ones that count.
  return parts.length && before > PERC_PAST.until && from < PERC_PAST.until ? { from: PERC_PAST.until, list: list.filter((c) => c.time >= PERC_PAST.until) } : { from, list };
}
/** The public source of a coin's pool gives the last 180 days, 1000 candles at a time; a day's rest from its border, for a question beyond it is refused. */
const POOL_DAYS = 179 * 86_400, POOL_BACK = 180 * 86_400, POOL_MOST = 1_000;
async function pool(address: string, base: PercInterval, before: number): Promise<Piece | null> {
  if (before < Date.now() / 1000 - POOL_DAYS) return null;
  const list = (await once(`${address}:${base}:${before}`, async () => percCoinCandles(await percAskPublic(percPoolCandlesUrl(address, base, { before, limit: POOL_MOST }))))).filter((c) => c.time < before);
  return list.length ? { from: list[0]!.time, list } : null;
}

export type PercPast = {
  /**
   * All loaded candles before the first one of `list`, oldest first. `was` is what the chart showed as its own until now:
   * what of it is older than the new list stays. Always give it once a source has spoken, or those candles are fetched again.
   */
  under: (list: readonly PercCandle[], was?: readonly PercCandle[]) => PercCandle[];
  /** Loads the next piece: what lies between two loaded stretches first, then what is older. True when there may be something new to draw. Never more than one at a time. */
  more: () => Promise<boolean>;
  /** Everything there is has been loaded. */
  ended: () => boolean;
  /** A stretch between two loaded ones is not here yet, as after a long sleep. It is to be loaded wherever the visitor looks. */
  gap: () => boolean;
  /** Everything from this moment on is here, or nothing older exists. */
  reaches: (from: number) => boolean;
  /** Milliseconds until the next question may be asked: longer after each one that had no answer. */
  wait: () => number;
  /** The last question had no answer. It is asked again as long as somebody looks there. */
  failed: () => boolean;
};
/** After a question without an answer the next one waits this long, twice as long after each further one, up to `REST_MOST`. */
const REST = 3_000, REST_MOST = 24_000;
/**
 * One chart's past: `of` is a big coin's ticker, "coin" for the PERC coin, or a pool's address. It keeps in mind which
 * stretches of time it has read, not which candles it has: a minute in which nothing was recorded is then no hole, and a
 * stretch that was never read is one, however short. Every answer moves a stretch's beginning back, so it comes to an end.
 */
export function percPast(of: string, base: PercInterval): PercPast {
  const step = percIntervalMs(base) / 1000, big = of in PERC_PAST.first, ask = big ? (before: number) => major(of, base, before) : (before: number) => pool(of === "coin" ? PERC_COIN_POOL : of, base, before);
  /** What was read, newest first. The first stretch ends where the chart's own list begins. */
  let known: { from: number; to: number }[] = [], older: PercCandle[] = [], done = false, going = false, fails = 0, rest = 0;
  const ended = () => done && known.length === 1;
  return {
    under(list, was = []) {
      if (!list.length) return older;
      const from = list[0]!.time, own = was.filter((c) => c.time < from);
      if (own.length) {
        // Where the new list goes on with the old one's next candle, nothing lies between. Otherwise there may be something, and the last one before it may not have been finished.
        const start = own[0]!.time, end = was[own.length]?.time === from ? from : own[own.length - 1]!.time;
        older = [...older.filter((c) => c.time < start), ...own];
        if (known[0] && known[0].to >= start) known[0].to = Math.max(known[0].to, end); else known.unshift({ from: start, to: end });
      }
      older = older.filter((c) => c.time < from);
      const last = known[known.length - 1];
      known = known.filter((k) => k.from < from && k.to > k.from);
      if (known[0] && known[0].to >= from) known[0].to = from; else known.unshift({ from, to: from });
      if (last && !known.includes(last) && known[0]!.from !== last.from) done = false;
      return older;
    },
    async more() {
      const top = known[0]; if (going || !top || ended() || Date.now() < rest) return false;
      going = true; const before = top.from;
      try {
        const piece = await ask(before), at = known.findIndex((k) => k.from === before), here = known[at], next = known[at + 1];
        fails = 0; if (!here) return true;
        // Nothing to be had here: what lies below a hole goes on right after it.
        if (!piece) { if (!next) { done = true; return false; } here.from = next.from; known.splice(at + 1, 1); return true; }
        // Read is only what lies above the next stretch: a page may reach over it into another hole.
        const low = next?.to ?? -Infinity, from = Math.max(Math.min(piece.from, before - step), next?.from ?? -Infinity), fresh = piece.list.filter((c) => c.time < before && c.time >= low), head = fresh[0]?.time ?? before;
        older = [...older.filter((c) => c.time < head), ...fresh, ...older.filter((c) => c.time >= before)];
        here.from = from;
        for (let k = known[at + 1]; k && k.to >= here.from; k = known[at + 1]) { here.from = Math.min(here.from, k.from); known.splice(at + 1, 1); }
        return true;
      } catch { fails += 1; rest = Date.now() + Math.min(REST_MOST, REST * 2 ** (fails - 1)); return false; } finally { going = false; }
    },
    ended, gap: () => known.length > 1, reaches: (from) => known.length === 1 && (done || known[0]!.from <= from), wait: () => Math.max(0, rest - Date.now()), failed: () => fails > 0,
  };
}
