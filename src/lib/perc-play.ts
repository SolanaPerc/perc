/**
 * The arithmetic behind the home page's leverage slider: what a price move does to a margin at a leverage.
 * Plain numbers before fees; the engine closes a position earlier, at the market's maintenance margin.
 */
export const PERC_PLAY_MOVE_MAX = 25;
export function percPlay(p: { margin: number; leverage: number; movePct: number; long: boolean }) {
  const size = p.margin * p.leverage;
  const raw = (size * (p.long ? p.movePct : -p.movePct)) / 100;
  const pnl = Math.max(raw, -p.margin);
  return { size, pnl, left: p.margin + pnl, wiped: raw <= -p.margin, wipeMovePct: 100 / p.leverage, returnPct: (pnl / p.margin) * 100 };
}
