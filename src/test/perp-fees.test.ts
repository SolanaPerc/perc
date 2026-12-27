// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PERC_BURN_UNAVAILABLE, percFeeAllocation, percFeeLaunchProblem } from "@/lib/perp-fees";

describe("PERC fee destination", () => {
  it("keeps developer-fee launches available", () => {
    expect(percFeeLaunchProblem("dev")).toBeNull();
  });
  it("refuses automatic burn launches instead of silently paying the developer", () => {
    expect(percFeeLaunchProblem("burn")).toBe(PERC_BURN_UNAVAILABLE);
  });
  it("allocates all developer fees to the developer, without a team share", () => {
    expect(percFeeAllocation("dev", 1_000_001n)).toEqual({ dev: 1_000_001n, burn: 0n, team: 0n });
  });
  it("plans all burn fees for PERC burn, without a developer or team share or lost dust", () => {
    expect(percFeeAllocation("burn", 1_000_001n)).toEqual({ dev: 0n, burn: 1_000_001n, team: 0n });
  });
  it("refuses negative trade fees", () => {
    expect(() => percFeeAllocation("burn", -1n)).toThrow("Trade fees cannot be negative");
  });
});