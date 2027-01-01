import { percIntervalMs, type PercCandle, type PercInterval } from "./perp-live";

/**
 * The reference candles as this site hands them out: one plain address for each big coin and interval with the same
 * answer for every visitor. For display only: nothing that checks, prices or sends an order reads this.
 */
export const percCandlesUrl = (coin: string, interval: PercInterval): string => `/api/perc-candles?coin=${coin}&interval=${interval}`;
/** How long one answer may be shared, in seconds: as it is, and then a little longer while a new one is fetched. A failed or empty one never is. */
export const PERC_CANDLES_CACHE = { fresh: 2, stale: 6 } as const;
export const PERC_CANDLES_SHARED = `public, max-age=${PERC_CANDLES_CACHE.fresh}, s-maxage=${PERC_CANDLES_CACHE.fresh}, stale-while-revalidate=${PERC_CANDLES_CACHE.stale}`;

/** One candle on its way and on the visitor's device: time in seconds, open, high, low, close, volume. */
export type PercCandleRow = [time: number, open: number, high: number, low: number, close: number, volume: number];
export const percCandleRows = (list: readonly PercCandle[]): PercCandleRow[] => list.map((c) => [c.time, c.open, c.high, c.low, c.close, c.volume]);

/** Older candles come in pages of so many, counted from 1 January 1970, so that everybody who looks back asks for the same ones. */
export const PERC_PAGE = 500;
export const percPageUrl = (coin: string, interval: PercInterval, page: number): string => `${percCandlesUrl(coin, interval)}&page=${page}`;
export const percPageOf = (time: number, interval: PercInterval): number => Math.floor((time * 1000) / percIntervalMs(interval) / PERC_PAGE);
const DAY_MS = 86_400_000, YEARS = Date.UTC(2024, 10, 1);
/** How far back the pages of each size reach. The larger sizes also lie on the site as files (`perc-past-file.ts`); their pages only join those to today. */
const PAGES_BACK: Record<PercInterval, number> = { "1m": 14 * DAY_MS, "5m": 60 * DAY_MS, "15m": 400 * DAY_MS, "1h": Infinity, "4h": Infinity, "1d": Infinity };
/** The earliest moment such pages hold, in milliseconds. */
export const percPagesFrom = (interval: PercInterval, now: number): number => Math.max(YEARS, now - PAGES_BACK[interval]);
export function percPageAllowed(interval: PercInterval, page: number, now: number): boolean {
  const span = PERC_PAGE * percIntervalMs(interval), from = page * span;
  return Number.isSafeInteger(page) && from <= now && from + span > percPagesFrom(interval, now);
}
/** A page that is wholly past never changes: a day in the browser, a month in the caches between. One still being filled is shared for half a minute, an empty one for an hour: that is one from before the coin was traded, for the server calls any other empty one a failure. */
export const percPageShared = (closed: boolean, any: boolean): string => (!closed ? "public, max-age=30, s-maxage=30" : any ? "public, max-age=86400, s-maxage=2592000" : "public, max-age=3600, s-maxage=3600");
