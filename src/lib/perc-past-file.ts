import type { PercCandle, PercInterval } from "./perp-live";

/**
 * Candles that are long past never change, so they lie on the site as small files, made once: the same
 * file for every visitor and nobody is asked for them again. Which files there are follows from the two dates below; a
 * file that is not needed is not fetched. What a chart can show with them is in `docs/perc-charts.md`. For display only.
 */
export const PERC_PAST = {
  /** Up to here (not including it) the files reach. What is younger comes from the live reading and the site's own pages. */
  until: 1_798_588_800,
  /** The first day in the files, and the first day of 15 minute candles. */
  first: { BTC: 1_600_819_200, ETH: 1_601_942_400, SOL: 1_622_764_800, HYPE: 1_740_441_600, XRP: 1_614_211_200, BNB: 1_601_337_600, DOGE: 1_619_568_000, SUI: 1_683_763_200 } as Record<string, number>,
  quarters: 1_767_225_600,
  /** From here on the candles have a volume. */
  sized: 1_756_684_800,
} as const;

/**
 * The first day of a coin's early daily candles: one more file, for the days before all the others. It is asked for only
 * when somebody looks that far back. A coin that is not named has none.
 */
export const PERC_PAST_EARLY: Record<string, number> = { HYPE: 1_732_838_400 };
/** The coins whose first candle is from their first day of trading. All others were traded before it. */
export const PERC_PAST_WHOLE: readonly string[] = ["HYPE"];

/** One stretch of the past: a file of its own. `to` is not included. */
export type PercPastPart = { url: string; from: number; to: number };
const at = (year: number, month: number) => Date.UTC(year, month, 1) / 1000;
/** The files of a coin's candles, oldest first: days in one, with the early ones in another before it, 4 hours in pairs of years, hours by the year, 15 minutes by the quarter. The smaller sizes have none. */
export function percPastParts(coin: string, base: PercInterval): PercPastPart[] {
  const months = base === "1h" ? 12 : base === "4h" ? 24 : base === "15m" ? 3 : base === "1d" ? 1200 : 0, born = PERC_PAST.first[coin];
  if (!months || born === undefined) return [];
  const first = base === "15m" ? Math.max(born, PERC_PAST.quarters) : born, early = base === "1d" ? PERC_PAST_EARLY[coin] : undefined, out: PercPastPart[] = early === undefined ? [] : [{ url: `/past/1/${coin}-1d-early.bin`, from: early, to: born }];
  for (let k = Math.floor(((new Date(first * 1000).getUTCFullYear() - 2000) * 12 + new Date(first * 1000).getUTCMonth()) / months) * months; ; k += months) {
    const from = at(2000, k), to = at(2000, k + months);
    if (from >= PERC_PAST.until) return out;
    const name = base === "1d" ? "all" : base === "15m" ? `${2000 + Math.floor(k / 12)}q${(k % 12) / 3 + 1}` : `${2000 + k / 12}`;
    out.push({ url: `/past/1/${coin}-${base}-${name}.bin`, from: Math.max(first, from), to: Math.min(to, PERC_PAST.until) });
  }
}

/**
 * A file's bytes as candles. It holds whole numbers, each as small as it can be: how many candles, the step between them,
 * the digits behind the point, from which candle on volume is known; then, one column after the other, the steps left
 * out before a candle, its open against the close before, its close against its open, and how far high and low reach
 * beyond both; then each volume as three digits and a power of ten. Null for anything that is not such a file.
 */
export function percPastRead(bytes: Uint8Array): PercCandle[] | null {
  let p = 0;
  const next = () => { let n = 0, k = 1; for (;;) { const b = bytes[p++]; if (b === undefined) throw new Error("short"); n += (b & 127) * k; if (b < 128) return n; k *= 128; } };
  const signed = () => { const n = next(); return n % 2 ? -(n + 1) / 2 : n / 2; };
  try {
    if (next() !== 1) return null;
    const count = next(), step = next(), unit = 10 ** next(), sized = next(), first = next();
    if (!(step > 0) || count > 100_000) return null;
    const column = (n: number, read: () => number) => Array.from({ length: n }, read);
    const skipped = column(count, next), opens = column(count, signed), closes = column(count, signed), highs = column(count, next), lows = column(count, next);
    const known = Math.max(0, count - sized), sizes = column(known, next), powers = column(known, signed), out: PercCandle[] = [];
    if (p !== bytes.length) return null;
    let time = first - step, close = 0;
    for (let i = 0; i < count; i += 1) {
      time += step * (1 + skipped[i]!);
      const open = close + opens[i]!; close = open + closes[i]!;
      const low = Math.min(open, close) - lows[i]!;
      if (!(low > 0)) return null;
      out.push({ time, open: open / unit, high: (Math.max(open, close) + highs[i]!) / unit, low: low / unit, close: close / unit, volume: i < sized ? 0 : Number(`${sizes[i - sized]!}e${powers[i - sized]!}`) });
    }
    return out;
  } catch { return null; }
}
/** Unpacks what lies on the site. A browser without this (before 2023) sees the past end where the files end. */
export async function percPastUnpack(packed: ArrayBuffer): Promise<PercCandle[]> {
  const plain = await new Response(new Response(packed).body!.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(), list = percPastRead(new Uint8Array(plain));
  if (!list) throw new Error("not a file of candles");
  return list;
}
