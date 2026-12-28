import { describe, expect, it } from "vitest";
import { percPoolTotals, percMarketHealth } from "@/lib/perc-analytics";
import { percApiPool, percApiMarket, type PercApiRow } from "@/lib/perc-api";
import { PERC_MARGINS } from "@/lib/perp-network";
const row: PercApiRow = { market: "m", dex: "d", coin: PERC_MARGINS[0]!.coin, launcher: "w", name: "Solana", symbol: "SOL", signature: "s", confirmed_at: "t", fee_destination: "dev", underlying: null, adapter_cfg: "c", amm_ctx: "r", lp_portfolio: "p", feed: "f" };
const pool = (coin: string, capital: bigint) => percApiPool({ ...row, coin }, { engine: null, feed: null, pool: { capital, lockedMargin: 1_000_000n, long: null, size: 0n } }, "https://x");
describe("transparency accounting", () => {
  it("never adds incompatible margin coins", () => {
    const totals = percPoolTotals([pool(PERC_MARGINS[0]!.coin, 2_000_000n), pool(PERC_MARGINS[1]!.coin, 5_000_000n)]);
    expect(totals).toHaveLength(2);
    expect(totals.map((t) => t.balance)).toEqual([3_000_000n, 6_000_000n]);
  });
  it("does not call a partial currency reading a total", () => {
    const totals = percPoolTotals([pool(row.coin, 2_000_000n), percApiPool(row, null, "https://x")]);
    expect(totals[0]).toMatchObject({ pools: 2, balance: null, capital: null, locked: null });
  });
  it("distinguishes unread feed state from fresh", () => {
    expect(percMarketHealth([percApiMarket(row, null, null, "https://x")])).toEqual({ fresh: 0, stale: 0, unread: 1 });
  });
});