import { percMarketName } from "@/lib/perp-network";
/**
 * Alerts. Pure. An alert is a rule kept on the visitor's device and checked by the page against numbers it reads
 * from Solana while a PERC tab is open; nothing is sent to a server and no alert reaches a closed browser. Each
 * alert fires once and then waits to be switched on again.
 */
export const PERC_ALERTS_KEY = "perc-alerts-v1", PERC_ALERTS_MAX = 20, PERC_ALERT_EVERY_MS = 20_000;
export type PercAlertKind = "above" | "below" | "feed_stale" | "near_liquidation";
export const PERC_ALERT_WORDS: Record<PercAlertKind, string> = { above: "Price rises to", below: "Price falls to", feed_stale: "Price feed goes stale", near_liquidation: "My position nears liquidation" };
export type PercAlert = { id: string; market: string; symbol: string; kind: PercAlertKind; /** 6-decimal price for above/below. */ price: string | null; /** Percent distance from liquidation for near_liquidation. */ percent: number | null; armed: boolean; firedAt: number | null };
/** What the page read for a market just now; a field that was not read is null and never fires an alert. */
export type PercAlertReading = { /** The market's stored price, which the liquidation estimate is worked out from. */ mark: bigint | null; /** The price feed's own price just now, for price alerts; null when it was not read or is too old. */ feed: bigint | null; feedAge: number | null; feedLimit: number; /** True when each order posts its own fresh price, so an old post stops nothing. */ postedWithOrder?: boolean; liquidation: bigint | null; long: boolean | null };

/** The message when an armed alert's condition holds on this reading, else null. */
export function percAlertDue(a: PercAlert, r: PercAlertReading, fmt: (price: bigint) => string, coin?: string | null): string | null {
  const name = percMarketName(a.symbol, coin);
  if (!a.armed) return null;
  if (a.kind === "above" || a.kind === "below") {
    if (r.feed === null || r.feed <= 0n || !a.price || !/^\d+$/.test(a.price)) return null;
    const level = BigInt(a.price);
    if (a.kind === "above" ? r.feed >= level : r.feed <= level) return `${name} is at $${fmt(r.feed)}, ${a.kind === "above" ? "at or above" : "at or below"} your $${fmt(level)} alert.`;
    return null;
  }
  if (a.kind === "feed_stale") return !r.postedWithOrder && r.feedAge !== null && r.feedAge > r.feedLimit ? `The ${a.symbol} price feed is stale, so ${name} takes no orders until it updates.` : null;
  if (r.mark === null || r.mark <= 0n || r.liquidation === null || r.long === null || a.percent === null) return null;
  const gap = r.long ? r.mark - r.liquidation : r.liquidation - r.mark, bps = gap <= 0n ? 0n : (gap * 10_000n) / r.mark;
  return bps <= BigInt(Math.round(a.percent * 100)) ? `Your ${name} ${r.long ? "long" : "short"} is ${(Number(bps) / 100).toFixed(2)}% from its estimated liquidation price of $${fmt(r.liquidation)}.` : null;
}
/** Why an alert cannot be added, or null. */
export function percAlertProblem(a: { kind: PercAlertKind; price: bigint | null; percent: number | null }, count: number): string | null {
  if (count >= PERC_ALERTS_MAX) return `You can keep ${PERC_ALERTS_MAX} alerts on this device. Remove one first.`;
  if ((a.kind === "above" || a.kind === "below") && (a.price === null || a.price <= 0n)) return "Enter a price above zero.";
  if (a.kind === "near_liquidation" && (a.percent === null || !(a.percent > 0) || a.percent > 50)) return "Enter a distance between 0 and 50 percent.";
  return null;
}
const kinds = new Set<string>(["above", "below", "feed_stale", "near_liquidation"]);
/** The alerts saved on this device; anything damaged is dropped. */
export function percAlertsLoad(text: string | null | undefined): PercAlert[] {
  try {
    const raw = JSON.parse(text ?? "") as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((v): PercAlert[] => {
      const a = v as Partial<PercAlert>;
      if (typeof a.id !== "string" || a.id.length > 40 || typeof a.market !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a.market) || typeof a.symbol !== "string" || a.symbol.length > 16 || !kinds.has(String(a.kind))) return [];
      const price = typeof a.price === "string" && /^\d{1,24}$/.test(a.price) ? a.price : null, percent = typeof a.percent === "number" && Number.isFinite(a.percent) ? a.percent : null;
      return [{ id: a.id, market: a.market, symbol: a.symbol.replace(/[^A-Za-z0-9]/g, ""), kind: a.kind as PercAlertKind, price, percent, armed: a.armed === true, firedAt: typeof a.firedAt === "number" ? a.firedAt : null }];
    }).slice(0, PERC_ALERTS_MAX);
  } catch { return []; }
}
/** Marks the alerts with these ids as fired at `now`: they stop until switched on again. */
export const percAlertsFired = (alerts: readonly PercAlert[], ids: readonly string[], now: number): PercAlert[] => alerts.map((a) => (ids.includes(a.id) ? { ...a, armed: false, firedAt: now } : a));
