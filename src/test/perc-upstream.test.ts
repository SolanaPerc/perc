import { describe, expect, it } from "vitest";
import { PERC_DEPLOYED_PROGRAMS, PERC_DEPLOYED_REVISION, percUpstreamArea, percUpstreamClassify } from "@/lib/perc-upstream";
import { PERC_MAINNET_PROGRAMS } from "@/lib/perc-mainnet";

describe("upstream tracker rules", () => {
  it("reads the area from a commit title", () => {
    expect(percUpstreamArea("Core: the offer loops advance with AccountView.nextPassed")).toBe("core");
    expect(percUpstreamArea("Oracle adapter: refuse a crank that cannot move the mark")).toBe("oracleadapter");
    expect(percUpstreamArea("pin lean-svm dea58dfc: the nine programs are byte for byte the same")).toBe("other");
    expect(percUpstreamArea("no prefix here")).toBe("other");
  });
  it("flags only deployed-area titles that read like a fix", () => {
    expect(percUpstreamClassify("Oracle adapter: refuse a crank that cannot move the mark")).toEqual({ area: "oracleadapter", touchesDeployed: true, watch: true });
    expect(percUpstreamClassify("Core: drop an unused import")).toMatchObject({ touchesDeployed: true, watch: false });
    // Governance and Incentives are not among PERC's deployed programs, whatever the title says.
    expect(percUpstreamClassify("Governance: fix the signer check")).toMatchObject({ touchesDeployed: false, watch: false });
    expect(percUpstreamClassify("README: what a human has to read")).toMatchObject({ touchesDeployed: false, watch: false });
  });
  it("tracks exactly the three engine programs on mainnet, by their recorded hashes", () => {
    expect(PERC_DEPLOYED_REVISION).toMatch(/^a0f07682[0-9a-f]{32}$/);
    expect(PERC_DEPLOYED_PROGRAMS.map((p) => p.sha256)).toEqual([PERC_MAINNET_PROGRAMS.core.elf, PERC_MAINNET_PROGRAMS.adapter.elf, PERC_MAINNET_PROGRAMS.matcher.elf]);
  });
});
