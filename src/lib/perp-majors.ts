/**
 * PERC: the big coins shown as reference markets. Pure: no network. Prices are Hyperliquid's public market data,
 * read by `perp-majors.server.ts`; a coin here is not a PERC market until someone launches it.
 */
export const PERC_MAJORS = [
  { symbol: "BTC", name: "Bitcoin" }, { symbol: "ETH", name: "Ethereum" }, { symbol: "SOL", name: "Solana" },
  { symbol: "HYPE", name: "Hyperliquid" }, { symbol: "XRP", name: "XRP" }, { symbol: "BNB", name: "BNB" },
  { symbol: "DOGE", name: "Dogecoin" }, { symbol: "SUI", name: "Sui" },
] as const;
export const PERC_MAJORS_SOURCE = "Hyperliquid";

export type PercMajor = { symbol: string; name: string; price: number; change24h: number | null; fundingHourly: number | null; volume24h: number | null };

const num = (v: unknown): number | null => { const n = typeof v === "string" || typeof v === "number" ? Number(v) : NaN; return Number.isFinite(n) ? n : null; };

/** The majors found in Hyperliquid's `metaAndAssetCtxs` answer, in our order. A coin without a positive price is left out. */
export function percMajorsRead(raw: unknown): PercMajor[] {
  if (!Array.isArray(raw) || raw.length < 2) return [];
  const universe = (raw[0] as { universe?: unknown } | null)?.universe, ctxs = raw[1];
  if (!Array.isArray(universe) || !Array.isArray(ctxs)) return [];
  const out: PercMajor[] = [];
  for (const major of PERC_MAJORS) {
    const at = universe.findIndex((u) => (u as { name?: unknown } | null)?.name === major.symbol);
    const ctx = at >= 0 ? (ctxs[at] as Record<string, unknown> | null | undefined) : null;
    if (!ctx) continue;
    const price = num(ctx["markPx"]), prev = num(ctx["prevDayPx"]);
    if (price === null || price <= 0) continue;
    out.push({ symbol: major.symbol, name: major.name, price, change24h: prev !== null && prev > 0 ? (price - prev) / prev : null, fundingHourly: num(ctx["funding"]), volume24h: num(ctx["dayNtlVlm"]) });
  }
  return out;
}

/** A price as text: more digits for small prices. */
export function percMajorPrice(price: number): string {
  const digits = price >= 1000 ? 0 : price >= 1 ? 2 : price >= 0.01 ? 4 : 6;
  return price.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
/** A signed percentage, such as +1.24%. */
export const percSigned = (ratio: number, digits = 2) => `${ratio >= 0 ? "+" : "−"}${Math.abs(ratio * 100).toFixed(digits)}%`;
/** Dollars in short form, such as $1.56B. */
export function percDollars(v: number): string {
  const [d, unit] = v >= 1e9 ? [1e9, "B"] : v >= 1e6 ? [1e6, "M"] : v >= 1e3 ? [1e3, "K"] : [1, ""];
  return `$${(v / d).toFixed(unit ? 2 : 0)}${unit}`;
}

export type PercPoint = { t: number; c: number };
export const PERC_CHART_HOURS = 24;
/** The closing prices of Hyperliquid's `candleSnapshot` answer, oldest first. Anything unreadable is left out. */
export function percCandlesRead(raw: unknown): PercPoint[] {
  if (!Array.isArray(raw)) return [];
  const out: PercPoint[] = [];
  for (const row of raw) {
    const t = num((row as { t?: unknown } | null)?.t), c = num((row as { c?: unknown } | null)?.c);
    if (t !== null && c !== null && c > 0) out.push({ t, c });
  }
  return out.sort((a, b) => a.t - b.t);
}
/** The saved closes with the live price as the newest point, so the line ends where the price is now. */
export function percWithLive(points: PercPoint[], price: number | null, now: number): PercPoint[] {
  if (price === null || !(price > 0) || !points.length) return points;
  return [...points, { t: Math.max(now, points[points.length - 1]!.t + 1), c: price }];
}
/** An SVG line through the points, fitted to a box; `area` closes it down to the floor. Fewer than two points: no line. */
export function percLine(points: PercPoint[], width: number, height: number, pad = 2): { line: string; area: string; low: number; high: number; lastY: number } | null {
  if (points.length < 2) return null;
  const low = Math.min(...points.map((p) => p.c)), high = Math.max(...points.map((p) => p.c));
  const t0 = points[0]!.t, span = points[points.length - 1]!.t - t0 || 1, range = high - low;
  const xy = points.map((p) => [((p.t - t0) / span) * width, range ? pad + (1 - (p.c - low) / range) * (height - 2 * pad) : height / 2] as const);
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  return { line, area: `${line}L${width} ${height}L0 ${height}Z`, low, high, lastY: xy[xy.length - 1]![1] };
}
