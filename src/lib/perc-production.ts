/** UI launch/sizing policy, not a change to the engine or existing market settings. */
export const PERC_PRODUCTION_MAX_LEVERAGE = 20;
export const percProductionLeverage = (max: number) => Math.max(1, Math.min(PERC_PRODUCTION_MAX_LEVERAGE, Math.floor(max)));
export const percProductionLaunchAllowed = (leverage: number) => [2, 5, 10, 20].includes(leverage);

/** Historical range relative to the most recent actual observation. Never creates candles or fills gaps. */
export function percChartRange<T extends { time: number }>(points: readonly T[], seconds: number | null): T[] {
  if (seconds === null || points.length === 0) return [...points];
  const latest = Math.max(...points.map((p) => p.time));
  return points.filter((p) => p.time >= latest - seconds);
}