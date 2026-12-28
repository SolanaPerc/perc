import { describe, expect, it } from "vitest";
import { PERC_CHART_PALETTES, PERC_CHART_STYLE, percCandleLook, percChartStyleRead } from "@/lib/perc-chart-style";

describe("percChartStyleRead", () => {
  it("gives the default for nothing saved or for text that is not a saved style", () => {
    for (const text of [null, undefined, "", "not json", "[]", "7", "null"]) expect(percChartStyleRead(text)).toEqual(PERC_CHART_STYLE);
  });
  it("keeps a saved style", () => {
    const saved = { kind: "bars", step: 900, palette: "contrast", hollow: true, wicks: false, borders: true, grid: false, priceLine: false, marks: false } as const;
    expect(percChartStyleRead(JSON.stringify(saved))).toEqual(saved);
  });
  it("falls back one setting at a time for unknown values", () => {
    const got = percChartStyleRead(JSON.stringify({ kind: "pie", step: 7, palette: "toString", hollow: "yes", grid: false }));
    expect(got).toEqual({ ...PERC_CHART_STYLE, grid: false });
  });
});

describe("percCandleLook", () => {
  it("uses the chosen colours", () => {
    const look = percCandleLook({ ...PERC_CHART_STYLE, palette: "contrast" });
    expect([look.up, look.down, look.upBody]).toEqual([PERC_CHART_PALETTES.contrast.up, PERC_CHART_PALETTES.contrast.down, PERC_CHART_PALETTES.contrast.up]);
  });
  it("draws the outline of a hollow candle even with borders off", () => {
    const look = percCandleLook({ ...PERC_CHART_STYLE, hollow: true, borders: false });
    expect(look.borders).toBe(true);
    expect(look.upBody).toBe("rgba(0,0,0,0)");
    expect(percCandleLook({ ...PERC_CHART_STYLE, hollow: false, borders: false }).borders).toBe(false);
  });
});
