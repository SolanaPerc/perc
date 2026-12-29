import { describe, expect, it } from "vitest";
import { percDepositFacts } from "@/lib/perc-onboarding";

describe("what a visitor is told before a deposit", () => {
  const facts = percDepositFacts({ unit: "USDC", feeBps: 10n, imBps: 1000n, mmBps: 500n, real: true, runnerLive: true });
  const all = facts.map((f) => f.text).join(" ");

  it("covers custody, collateral, fees and liquidation, in that order", () => {
    expect(facts.map((f) => f.id)).toEqual(["custody", "collateral", "fees", "liquidation"]);
    for (const f of facts) { expect(f.title.length).toBeGreaterThan(3); expect(f.text.length).toBeGreaterThan(80); }
  });

  it("says who holds the key in both ways of signing in", () => {
    const custody = facts[0]!.text;
    expect(custody).toContain("this site never holds your key");
    expect(custody).toContain("the site holds that wallet’s key");
    expect(custody).toContain("lost password cannot be reset");
    expect(custody).toContain("Nobody outside PERC has reviewed");
  });

  it("takes every number from the market it was given", () => {
    expect(facts[1]!.text).toContain("at least 10% of its value");
    expect(facts[1]!.text).toContain("up to 10x leverage");
    expect(facts[2]!.text).toContain("trade fee of 0.1% of its value");
    expect(facts[3]!.text).toContain("falls below 5% of the position’s value");
    const other = percDepositFacts({ unit: "PERC", feeBps: 100n, imBps: 500n, mmBps: 250n, real: true, runnerLive: true }).map((f) => f.text).join(" ");
    expect(other).toContain("Deposits here are PERC");
    expect(other).toContain("trade fee of 1%");
    expect(other).toContain("up to 20x leverage");
    expect(other).toContain("falls below 2.5%");
  });

  it("leaves a number out when the market was not read, instead of guessing one", () => {
    const blind = percDepositFacts({ unit: "USDC", feeBps: null, imBps: null, mmBps: null, real: true, runnerLive: true }).map((f) => f.text).join(" ");
    expect(blind).not.toMatch(/\d+(\.\d+)?%/);
    expect(blind).not.toMatch(/\dx leverage/);
    expect(blind).toContain("the market’s trade fee");
    expect(blind).toContain("the market’s liquidation margin");
  });

  it("says the whole deposit is at risk, that there is no funding, and that the runner is hosted", () => {
    expect(all).toContain("a loss can take the whole deposit");
    expect(all).toContain("charge no funding");
    expect(all).toContain("a runner this website hosts");
    expect(all).toContain("real money");
  });

  it("says so when the runner is off, and that test coins have no value off mainnet", () => {
    expect(percDepositFacts({ unit: "USDC", feeBps: 10n, imBps: 1000n, mmBps: 500n, real: true, runnerLive: false })[3]!.text).toContain("switched off right now");
    expect(percDepositFacts({ unit: "USDC", feeBps: 10n, imBps: 1000n, mmBps: 500n, real: false, runnerLive: true })[1]!.text).toContain("test coins with no value");
  });

  it("promises nothing: no exit, fill or protection is called certain", () => {
    expect(all).not.toMatch(/\balways\b|\bguaranteed\b|\bsafe\b|\brisk-free\b|cannot lose|will be (closed|filled)/i);
    expect(all).toContain("not a guarantee");
  });
});
