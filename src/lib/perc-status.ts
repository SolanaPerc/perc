import { PERC_OLD_ENGINE_CLOSING } from "./perc-old-engine";

/**
 * PERC's status page rules. Pure: it judges readings handed to it. Every figure on the status page is a measurement
 * taken when the page was asked; a reading that failed is "unknown", never "ok" and never zero. No uptime percentage
 * is derived: a count of finished checks is not a measure of availability.
 */
export type PercStatusLevel = "ok" | "degraded" | "down" | "unknown";
/** The liquidation runner starts every five minutes; two missed turns plus slack counts as late. */
export const PERC_STATUS_KEEPER_LATE_SECONDS = 15 * 60;

export type PercStatusReading = {
  /** Whether Solana answered the server's question just now; null when it was not asked. */
  solana: { reachable: boolean; slot: number | null; ms: number | null } | null;
  database: { reachable: boolean };
  keeper: { enabled: boolean | null; lastCheckAt: string | null; failedChecks24h: number | null; unsettled: number | null };
  /**
   * "onorder": a price account that is only written inside an order's own transaction, so it is old between orders by
   * design. `number` is there for a market on one of PERC's own numbers: whether it takes an opening order on the
   * newest reading, and null when that was not read.
   */
  feeds: { state: PercFeedWord; number?: PercStatusNumber | null }[] | null;
};
export type PercFeedWord = "fresh" | "stale" | "unread" | "onorder";
export type PercStatusNumber = { opens: boolean; offBps?: number | null; readAt?: string | null };

export function percKeeperLevel(k: PercStatusReading["keeper"], now: number): PercStatusLevel {
  if (k.enabled === null) return "unknown";
  if (!k.enabled) return "down";
  if (!k.lastCheckAt) return "unknown";
  const age = (now - Date.parse(k.lastCheckAt)) / 1000;
  if (!Number.isFinite(age)) return "unknown";
  if (age > PERC_STATUS_KEEPER_LATE_SECONDS) return "degraded";
  if ((k.failedChecks24h ?? 0) > 0 || (k.unsettled ?? 0) > 0) return "degraded";
  return "ok";
}
export function percFeedsLevel(feeds: PercStatusReading["feeds"]): PercStatusLevel {
  if (feeds === null) return "unknown";
  if (feeds.length === 0) return "ok";
  if (feeds.some((f) => f.state === "unread" || f.number === null)) return "unknown";
  return feeds.some((f) => f.state === "stale" || f.number?.opens === false) ? "degraded" : "ok";
}
/** One word for the whole page: the worst known part, and "unknown" only when nothing worse is known. */
export function percStatusOverall(r: PercStatusReading, now: number): PercStatusLevel {
  const parts: PercStatusLevel[] = [
    r.database.reachable ? "ok" : "down",
    r.solana === null ? "unknown" : r.solana.reachable ? "ok" : "down",
    percKeeperLevel(r.keeper, now), percFeedsLevel(r.feeds),
  ];
  for (const level of ["down", "degraded", "unknown"] as const) if (parts.includes(level)) return level;
  return "ok";
}
export const PERC_STATUS_WORDS: Record<PercStatusLevel, string> = { ok: "Operating", degraded: "Degraded", down: "Not working", unknown: "Not read" };
/** What a market that takes no opening order is called, on every page. */
export const PERC_CLOSE_ONLY_WORDS = "Close and withdraw only";
/** True for text shaped like a Solana transaction signature. */
export const percSignatureShape = (text: string): boolean => /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(text);

/** The parts of the status answer that say why its one word is not "Operating". */
export type PercStatusParts = {
  database: { state: PercStatusLevel }; solana: { state: PercStatusLevel };
  liquidationRunner: { state: PercStatusLevel; failedChecks24h: number | null; unsettledTransactions: number | null };
  priceFeeds: { feeds: { name: string; state: PercFeedWord; number?: PercStatusNumber | null }[] | null };
};
/**
 * What stands under the page's one word: why it is not "Operating", the weightiest reason first, and that every market only closes
 * while the first engine does (`closed`). Empty when there is nothing to say. `named` is false for a visitor who has not said yes to
 * the 18+ question: markets are then counted, not named.
 */
export function percStatusReasons(s: PercStatusParts, named = true, closed: boolean = PERC_OLD_ENGINE_CLOSING): string[] {
  const out: string[] = [], runner = s.liquidationRunner, feeds = s.priceFeeds.feeds, list = (l: { name: string }[]) => (named ? l.map((f) => f.name).join(", ") : `${l.length} market${l.length === 1 ? "" : "s"}`);
  if (s.database.state !== "ok") out.push("The saved records could not be read.");
  if (s.solana.state !== "ok") out.push("Solana did not answer.");
  if (runner.state === "down") out.push("The liquidation runner is switched off.");
  if (runner.state === "unknown") out.push("The liquidation runner was not read.");
  if (runner.state === "degraded") out.push((runner.failedChecks24h ?? 0) > 0 ? `${runner.failedChecks24h} liquidation check${runner.failedChecks24h === 1 ? "" : "s"} failed in 24 hours.` : (runner.unsettledTransactions ?? 0) > 0 ? "A liquidation is not settled yet." : `The last liquidation check is over ${PERC_STATUS_KEEPER_LATE_SECONDS / 60} minutes old.`);
  if (feeds === null) return [...out, "The market prices were not read."];
  const unread = feeds.filter((f) => f.state === "unread" || f.number === null), stale = feeds.filter((f) => f.state === "stale"), closing = feeds.filter((f) => f.number?.opens === false && !unread.includes(f));
  if (stale.length) out.push(`${list(stale)}: waiting for a fresh price.`);
  if (closed && feeds.length) out.push(`${feeds.length === 1 ? list(feeds) : `All ${feeds.length} markets`}: ${PERC_CLOSE_ONLY_WORDS.toLowerCase()}.`);
  else if (closing.length) out.push(`${list(closing)}: ${PERC_CLOSE_ONLY_WORDS.toLowerCase()}.`);
  if (unread.length) out.push(`${list(unread)}: not read.`);
  return out;
}

/**
 * What one market's feed state means for a trader, kept apart from whether the service answers. "Service up" does not
 * mean a market can take an order, and a market that takes orders does not mean an exit will be accepted: the engine
 * decides that when the transaction lands. Nothing here promises execution. `number` is given for a market on one of
 * PERC's own numbers only: null when it was not read. While the first engine closes (`closing`) none of its markets takes a
 * new order, whatever its price; closing and withdrawing are as before.
 */
export function percMarketReadiness(state: PercFeedWord, number?: PercStatusNumber | null, closing: boolean = PERC_OLD_ENGINE_CLOSING): { orders: string; exits: string; next: string } {
  if (closing) { const r = percMarketReadiness(state, number, false); return { ...r, orders: PERC_CLOSE_ONLY_WORDS, next: state === "fresh" || state === "onorder" ? "This market is closing, so nothing new can be opened here." : r.next }; }
  if (number !== undefined && (state === "fresh" || state === "onorder")) {
    const exits = "Can be sent; the price is renewed inside the order";
    if (number === null) return { orders: "Not known", exits, next: "The number behind this market was not read just now. Nothing is assumed; read again in a moment." };
    if (!number.opens) return { orders: PERC_CLOSE_ONLY_WORDS, exits, next: number.offBps == null ? "This number has no reading, so nothing can be opened on it." : `The price on Solana is ${(number.offBps / 100).toFixed(1)}% from the newest reading and moves toward it one post at a time. Until a post brings it within 1%, the site opens no new position here.` };
  }
  if (state === "fresh") return { orders: "Can be sent", exits: "Can be sent", next: "Each order is rehearsed before your wallet is asked." };
  if (state === "onorder") return { orders: "Can be sent; the price is renewed inside the order", exits: "Can be sent; the price is renewed inside the order", next: number ? "The number is read again for each order. If it cannot be read, only closing, reducing and withdrawing are built." : "Each order is rehearsed before your wallet is asked." };
  if (state === "stale") return { orders: "Waiting for a fresh price", exits: "Waiting for a fresh price", next: "The engine refuses an old price for closes too. Try again when the feed is fresh; your position and collateral stay on Solana." };
  return { orders: "Not known", exits: "Not known", next: "Solana did not answer for this market. Nothing is assumed; read again in a moment." };
}
