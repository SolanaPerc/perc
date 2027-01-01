import { percCoinCandles, percPoolCandlesUrl } from "./perc-coin";
import type { PercBar } from "./perc-live-chart";
import type { PercInterval } from "./perp-live";

/**
 * Candle history of a coin's pool from the public source, read in the visitor's browser. The source shares each answer
 * for half a minute and allows only a few questions a minute, so every chart on the page asks through here: one question
 * at a time, spaced out, the same answer for the same question, and a growing pause when the source says it is busy.
 */
export type PercHistory = { bars: PercBar[]; /** When the answer came, in milliseconds. */ readAt: number };
const SHARED = 28_000, GAP = 1_200;
const kept = new Map<string, PercHistory>(), going = new Map<string, Promise<PercHistory>>();
let line: Promise<unknown> = Promise.resolve(), asked = 0, busyUntil = 0, busy = 0;
const wait = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

/** The history kept from an earlier answer, if any: shown at once while a newer one is fetched. */
export const percHistoryKept = (pool: string, interval: PercInterval) => kept.get(`${pool}:${interval}`) ?? null;
/** Asks the public source one thing, in turn. Rejects at once while the source is busy, so the caller comes back later. */
export function percAskPublic(url: string): Promise<unknown> {
  if (Date.now() < busyUntil) return Promise.reject(new Error("The candle source is busy."));
  const ask = line.catch(() => undefined).then(async () => {
    const rest = asked + GAP - Date.now(); if (rest > 0) await wait(rest);
    if (Date.now() < busyUntil) throw new Error("The candle source is busy.");
    asked = Date.now();
    // A refusal here carries no permission header, so the browser reports it as a failed request: both mean "ask later".
    let answer: Response;
    try { answer = await fetch(url, { headers: { accept: "application/json" } }); if (!answer.ok) throw new Error(`status ${answer.status}`); }
    catch (e) { busy = Math.min(4, busy + 1); busyUntil = Date.now() + 8_000 * 2 ** (busy - 1); throw e; }
    busy = 0;
    return answer.json() as Promise<unknown>;
  });
  line = ask.catch(() => undefined);
  return ask;
}
export function percHistory(pool: string, interval: PercInterval): Promise<PercHistory> {
  const key = `${pool}:${interval}`, have = kept.get(key);
  if (have && Date.now() - have.readAt < SHARED) return Promise.resolve(have);
  const already = going.get(key); if (already) return already;
  const ask = percAskPublic(percPoolCandlesUrl(pool, interval)).then((raw) => {
    const got = { bars: percCoinCandles(raw), readAt: Date.now() };
    kept.set(key, got); if (kept.size > 24) kept.delete(kept.keys().next().value!);
    return got;
  }).finally(() => going.delete(key));
  going.set(key, ask);
  return ask;
}
