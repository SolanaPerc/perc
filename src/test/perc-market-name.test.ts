import { describe, expect, it } from "vitest";
import { PERC_MARGINS, percMarketName } from "@/lib/perp-network";

describe("market names", () => {
  it("names a market by the coin it follows, then the coin it is counted in", () => {
    const perc = PERC_MARGINS.find((m) => m.name === "PERC")!, usdc = PERC_MARGINS.find((m) => m.name === "USDC")!;
    expect(percMarketName("SOL", perc.coin)).toBe("SOL / PERC");
    expect(percMarketName("SOL", usdc.coin)).toBe("SOL / USDC");
    expect(percMarketName("SOL", "PERC")).toBe("SOL / PERC");
  });
  it("never invents a paying coin for a reference market", () => {
    expect(percMarketName("BTC")).toBe("BTC perp");
    expect(percMarketName("BTC", "not-a-margin-coin")).toBe("BTC perp");
  });
});
