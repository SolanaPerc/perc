import { describe, expect, it } from "vitest";
import { percPortfolioTotals } from "@/lib/perc-portfolio";
import { PERC_CUSTODY_COMPARE, percAccountFundingFacts, percVaultDepositFacts } from "@/lib/perc-onboarding";

describe("portfolio totals", () => {
  it("never adds USDC and PERC together", () => {
    const t = percPortfolioTotals([{ coin: "USDC", capital: 10n, locked: 5n, open: true, pnl: 2n }, { coin: "PERC", capital: 1_000n, locked: 0n, open: false, pnl: null }, { coin: "USDC", capital: 3n, locked: 0n, open: false, pnl: null }]);
    expect(t.map((x) => x.coin)).toEqual(["USDC", "PERC"]);
    expect(t[0]).toMatchObject({ deposited: 18n, locked: 5n, free: 13n, unrealized: 2n, positions: 1, markets: 2, pnlMissing: 0 });
    expect(t[1]).toMatchObject({ deposited: 1_000n, locked: 0n, free: 1_000n, unrealized: null, positions: 0 });
  });
  it("an unread account makes the coin's totals missing, not smaller", () => {
    const t = percPortfolioTotals([{ coin: "USDC", capital: 10n, locked: 5n, open: false, pnl: null }, { coin: "USDC", capital: null, locked: null, open: false, pnl: null }]);
    expect(t[0]).toMatchObject({ deposited: null, locked: null, free: null, markets: 2 });
  });
  it("a position without a known entry is counted as missing, not as zero profit", () => {
    const t = percPortfolioTotals([{ coin: "USDC", capital: 1n, locked: 1n, open: true, pnl: null }, { coin: "USDC", capital: 1n, locked: 1n, open: true, pnl: -4n }]);
    expect(t[0]).toMatchObject({ unrealized: -4n, pnlMissing: 1, positions: 2 });
    expect(percPortfolioTotals([{ coin: "USDC", capital: 1n, locked: 1n, open: true, pnl: null }])[0]!.unrealized).toBeNull();
  });
  it("no rows, no totals", () => expect(percPortfolioTotals([])).toEqual([]));
});

describe("what is said before funding", () => {
  const all = [...percAccountFundingFacts(), ...percVaultDepositFacts({ unit: "USDC", cap: "10.00", min: "1.00", instant: true, marketLabel: "SOL at 10x" })].map((f) => f.text).join(" ") + PERC_CUSTODY_COMPARE.map((r) => `${r.account} ${r.wallet}`).join(" ");
  it("promises no exit, no return and no safety", () => {
    expect(all).not.toMatch(/\balways\b|at any time|anytime|guaranteed to|risk-free|\bsafe\b|cannot lose|audited/i);
    expect(all).toMatch(/not guaranteed/);
  });
  it("says the site holds a PERC account's key and that a wallet's key stays with the visitor", () => {
    const key = PERC_CUSTODY_COMPARE.find((r) => r.id === "key")!;
    expect(key.account).toMatch(/This site/); expect(key.wallet).toMatch(/never sees it/);
    expect(percAccountFundingFacts().find((f) => f.id === "custody")!.text).toMatch(/custody by the site/);
  });
  it("the vault facts carry the vault's own terms and leave out an unread one", () => {
    const f = percVaultDepositFacts({ unit: "USDC", cap: "10.00", min: null, instant: null, marketLabel: "SOL at 10x" });
    expect(f.find((x) => x.id === "fees")!.text).toContain("10.00 USDC");
    expect(f.find((x) => x.id === "fees")!.text).not.toContain("smallest deposit");
    expect(f.find((x) => x.id === "exit")!.text).toMatch(/waiting rule/);
    expect(f.find((x) => x.id === "custody")!.text).toMatch(/nobody outside PERC has reviewed/);
  });
});
