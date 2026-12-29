/**
 * PERC's status page rules. Pure: it judges readings handed to it. Every figure on the status page is a measurement
 * taken when the page was asked; a reading that failed is "unknown", never "ok" and never zero. No uptime percentage
 * is derived: a count of finished checks is not a measure of availability.
 */
export type PercStatusLevel = "ok" | "degraded" | "down" | "unknown";
/** The liquidation runner is scheduled every five minutes; two missed turns plus slack counts as late. */
export const PERC_STATUS_KEEPER_LATE_SECONDS = 15 * 60;

export type PercStatusReading = {
  /** Whether Solana answered the server's question just now; null when it was not asked. */
  solana: { reachable: boolean; slot: number | null; ms: number | null } | null;
  database: { reachable: boolean };
  keeper: { enabled: boolean | null; lastCheckAt: string | null; failedChecks24h: number | null; unsettled: number | null };
  /** "onorder": a price account that is only written inside an order's own transaction, so it is old between orders by design. */
  feeds: { state: "fresh" | "stale" | "unread" | "onorder" }[] | null;
};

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
  if (feeds.some((f) => f.state === "unread")) return "unknown";
  return feeds.some((f) => f.state === "stale") ? "degraded" : "ok";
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
/** True for text shaped like a Solana transaction signature. */
export const percSignatureShape = (text: string): boolean => /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(text);
