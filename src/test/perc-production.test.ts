import { describe, expect, it } from "vitest";
import { percProductionLeverage, percProductionLaunchAllowed, percChartRange } from "@/lib/perc-production";
describe("normal production UI policy", () => {
  it("offers at most 20x and never raises a lower engine ceiling", () => {
    expect(percProductionLeverage(100)).toBe(20);
    expect(percProductionLeverage(10)).toBe(10);
    expect(percProductionLaunchAllowed(100)).toBe(false);
    expect(percProductionLaunchAllowed(20)).toBe(true);
    expect(percProductionLaunchAllowed(500)).toBe(false);
  });
  it("ranges include only real observations, preserving gaps and the boundary", () => {
    const points = [{ time: 0 }, { time: 100 }, { time: 300 }, { time: 500 }];
    expect(percChartRange(points, 200)).toEqual([{ time: 300 }, { time: 500 }]);
    expect(percChartRange(points, null)).toEqual(points);
    expect(percChartRange([], 3600)).toEqual([]);
  });
});