/**
 * How a visitor has chosen to draw PERC's market chart. Appearance only: none of these settings changes a price,
 * a candle's values or which readings are shown. Kept on the visitor's own device.
 */
export const PERC_CHART_STYLE_KEY = "perc-chart-style-v1";

export const PERC_CHART_KINDS = ["candles", "bars", "line", "area"] as const;
export type PercChartKind = (typeof PERC_CHART_KINDS)[number];
export const PERC_CHART_STEPS = [60, 300, 900, 3600] as const;

/** Rising and falling colours a visitor can pick; "contrast" avoids red against green. */
export const PERC_CHART_PALETTES = {
  classic: { label: "Green / red", up: "#16b881", down: "#f0525a" },
  contrast: { label: "White / orange", up: "#ededed", down: "#ff9a3d" },
  ice: { label: "White / grey", up: "#f2f2f2", down: "#5e5e5e" },
  mono: { label: "Grey", up: "#b8b8b8", down: "#707070" },
} as const;
export type PercChartPalette = keyof typeof PERC_CHART_PALETTES;

export type PercChartStyle = {
  kind: PercChartKind;
  /** Seconds in one candle. */
  step: number;
  palette: PercChartPalette;
  /** Rising candles drawn as an outline. */
  hollow: boolean;
  wicks: boolean;
  borders: boolean;
  grid: boolean;
  /** The dotted line at the latest price. */
  priceLine: boolean;
  /** Arrows at real orders. */
  marks: boolean;
};

export const PERC_CHART_STYLE: PercChartStyle = { kind: "candles", step: 300, palette: "classic", hollow: false, wicks: true, borders: false, grid: true, priceLine: true, marks: true };

/** Reads a saved style; anything missing, unknown or malformed falls back to the default for that one setting. */
export function percChartStyleRead(text: string | null | undefined): PercChartStyle {
  let raw: unknown = null;
  try { raw = text ? JSON.parse(text) : null; } catch { raw = null; }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ...PERC_CHART_STYLE };
  const r = raw as Record<string, unknown>, d = PERC_CHART_STYLE;
  const flag = (key: keyof PercChartStyle, fallback: boolean) => (typeof r[key] === "boolean" ? (r[key] as boolean) : fallback);
  const kind = PERC_CHART_KINDS.find((k) => k === r["kind"]) ?? d.kind;
  const step = PERC_CHART_STEPS.find((s) => s === r["step"]) ?? d.step;
  const palette = typeof r["palette"] === "string" && Object.hasOwn(PERC_CHART_PALETTES, r["palette"]) ? (r["palette"] as PercChartPalette) : d.palette;
  return { kind, step, palette, hollow: flag("hollow", d.hollow), wicks: flag("wicks", d.wicks), borders: flag("borders", d.borders), grid: flag("grid", d.grid), priceLine: flag("priceLine", d.priceLine), marks: flag("marks", d.marks) };
}

/** The colours and switches the candle series is given for a style. A hollow candle needs its outline to be seen. */
export function percCandleLook(style: PercChartStyle): { up: string; down: string; upBody: string; borders: boolean; wicks: boolean } {
  const { up, down } = PERC_CHART_PALETTES[style.palette];
  return { up, down, upBody: style.hollow ? "rgba(0,0,0,0)" : up, borders: style.borders || style.hollow, wicks: style.wicks };
}
