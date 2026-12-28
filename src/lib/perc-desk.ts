/**
 * The trading desk's device-side helpers. Pure. Favourite and recently opened markets are a preference kept on the
 * visitor's device; the order estimate is arithmetic on numbers already read from Solana and is labelled an estimate.
 */
import { percLiquidationPrice, percOrder, type PercPosition } from "./perp-trade";

export const PERC_FAV_MAX = 24, PERC_RECENT_MAX = 6, PERC_DESK_KEY = "perc-desk-v1";
export type PercDesk = { favs: string[]; recent: string[] };
const address = (v: unknown): v is string => typeof v === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v);
const clean = (v: unknown, max: number): string[] => (Array.isArray(v) ? [...new Set(v.filter(address))].slice(0, max) : []);
/** What the device saved, or an empty desk when it is missing or damaged. */
export function percDeskRead(text: string | null | undefined): PercDesk {
  try { const v = JSON.parse(text ?? "") as { favs?: unknown; recent?: unknown } | null; return { favs: clean(v?.favs, PERC_FAV_MAX), recent: clean(v?.recent, PERC_RECENT_MAX) }; }
  catch { return { favs: [], recent: [] }; }
}
/** Adds a market to the favourites, or removes it when it is one. The newest favourite comes first. */
export function percFavToggle(desk: PercDesk, market: string): PercDesk {
  if (!address(market)) return desk;
  return { ...desk, favs: desk.favs.includes(market) ? desk.favs.filter((m) => m !== market) : [market, ...desk.favs].slice(0, PERC_FAV_MAX) };
}
/** Notes that a market was opened: it moves to the front of the recent list. */
export function percRecentPush(desk: PercDesk, market: string): PercDesk {
  if (!address(market) || desk.recent[0] === market) return desk;
  return { ...desk, recent: [market, ...desk.recent.filter((m) => m !== market)].slice(0, PERC_RECENT_MAX) };
}
/** Markets with favourites first (in the visitor's order), then recently opened ones, then the rest as given. */
export function percDeskSort<M extends { market: string }>(markets: readonly M[], desk: PercDesk): M[] {
  const rank = (m: M) => { const f = desk.favs.indexOf(m.market); if (f >= 0) return f; const r = desk.recent.indexOf(m.market); return r >= 0 ? PERC_FAV_MAX + r : PERC_FAV_MAX + PERC_RECENT_MAX; };
  return markets.map((m, i) => ({ m, i })).sort((a, b) => rank(a.m) - rank(b.m) || a.i - b.i).map((x) => x.m);
}

/**
 * The account after an order of `size` on one side, filled at the market price: the position it would hold, its
 * value less the trade fee, and the price at which that position would reach the liquidation margin. The pool's
 * spread and any price move before the fill are not included, so this is an estimate, never a promise.
 */
export function percAfterOrder(o: { position: PercPosition | null; equity: bigint; long: boolean; size: bigint; mark: bigint; feeBps: bigint; mmBps: bigint }): { position: PercPosition | null; equity: bigint; fee: bigint; liquidation: bigint | null } | null {
  if (o.size <= 0n || o.mark <= 0n) return null;
  const plan = percOrder(o.long, o.size, o.position), fee = (plan.qty * o.mark * o.feeBps) / 1_000_000n / 10_000n, equity = o.equity - fee;
  const size = plan.reduces ? (o.position?.size ?? 0n) - plan.qty : (o.position?.size ?? 0n) + plan.qty;
  const position = size > 0n ? { long: plan.reduces ? o.position!.long : o.long, size } : null;
  return { position, equity, fee, liquidation: position && equity > 0n ? percLiquidationPrice({ long: position.long, size: position.size, equity, mark: o.mark, mmBps: o.mmBps }) : null };
}
