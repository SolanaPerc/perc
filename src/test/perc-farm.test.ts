import { describe, expect, it } from "vitest";
import { PERC_FARM_LIVE, PERC_UNITS, percFarmAmount, percFarmApply, percFarmDisplay, percFarmOpen, percFarmQuote, percFarmReward } from "@/lib/perc-farm";
import { PERC_FARM_DEMO, PERC_FARM_OTHERS, PERC_FARM_SPONSOR, PERC_FARM_YOU, percFarmClose, percFarmOutlook, percFarmPretty, percFarmSetup, percFarmShare } from "@/lib/perc-farm-sim";

const P = PERC_UNITS, demo = () => { const s = percFarmSetup({ budget: "1000", others: "9000", stake: "1000" }); if (!s.ok) throw new Error(s.error); return s.farm; };

describe("farm amounts", () => {
  it("reads and prints six-decimal PERC", () => {
    expect(percFarmAmount("1000")).toBe(1000n * P);
    expect(percFarmAmount(" 0.000001 ")).toBe(1n);
    expect(percFarmAmount("12.5")).toBe(12_500_000n);
    expect(percFarmDisplay(12_500_000n)).toBe("12.5");
    expect(percFarmDisplay(1n)).toBe("0.000001");
    expect(percFarmPretty(1_234_567_890_000n)).toBe("1,234,567.89");
  });
  it("refuses malformed, negative, over-precise and oversized input", () => {
    for (const bad of ["", "abc", "-1", "1.", ".5", "1.1234567", "1,000", "1e3", "99999999999999"]) expect(() => percFarmAmount(bad), bad).toThrow(RangeError);
  });
  it("says the program is deployed", () => expect(PERC_FARM_LIVE).toBe(true));
});

describe("farm reward arithmetic", () => {
  it("a 10% share of 1,000 PERC pays 50 halfway and 100 at the end", () => {
    const r = (slot: bigint) => percFarmReward(1000n * P, 1000n * P, 10_000n * P, 100n, 10_000n, slot);
    expect(r(100n)).toBe(0n);
    expect(r(5_100n)).toBe(50n * P);
    expect(r(10_100n)).toBe(100n * P);
    expect(r(99_999n)).toBe(100n * P);
  });
  it("floors the allocation, then the elapsed part", () => {
    expect(percFarmReward(100n, 1n, 3n, 0n, 2n, 1n)).toBe(16n);
    expect(percFarmReward(100n, 1n, 3n, 0n, 2n, 2n)).toBe(33n);
  });
  it("pays nothing with no stake enrolled and refuses a stake above the total", () => {
    expect(percFarmReward(100n, 0n, 0n, 0n, 10n, 5n)).toBe(0n);
    expect(() => percFarmReward(100n, 2n, 1n, 0n, 10n, 5n)).toThrow(/exceeds/);
  });
  it("prints shares", () => {
    expect(percFarmShare(1000n, 10_000n)).toBe("10%");
    expect(percFarmShare(1n, 3n)).toBe("33.33%");
    expect(percFarmShare(1n, 0n)).toBe("0%");
  });
});

describe("the demo round, step by step", () => {
  it("enrolls the actors before the cutoff", () => {
    const farm = demo();
    expect(farm.slot).toBe(PERC_FARM_DEMO.enroll);
    expect(farm.denominator).toBe(10_000n * P);
    expect(farm.principal).toBe(10_000n * P);
    expect(farm.reserve).toBe(1000n * P);
  });
  it("previews the default midpoint and end exits", () => {
    const mid = percFarmOutlook(demo(), 5_100n), end = percFarmOutlook(demo(), 10_100n);
    expect(mid).toMatchObject({ principal: 1000n * P, reward: 50n * P, total: 1050n * P, full: 100n * P, othersReward: 900n * P, sponsorRefund: 50n * P });
    expect(end).toMatchObject({ reward: 100n * P, total: 1100n * P, sponsorRefund: 0n });
  });
  it("exits halfway, the others exit at the end, then the sponsor reclaims the rest", () => {
    const out = percFarmApply(demo(), { kind: "exit", owner: PERC_FARM_YOU }, 5_100n);
    expect(out.principalReturned).toBe(1000n * P);
    expect(out.reward).toBe(50n * P);
    expect(out.farm.denominator).toBe(10_000n * P); // frozen: an exit after the start does not shrink it
    expect(() => percFarmApply(out.farm, { kind: "reclaim", owner: PERC_FARM_SPONSOR }, 10_100n)).toThrow(/every participant/);
    const closed = percFarmClose(out.farm);
    expect(closed.othersReward).toBe(900n * P);
    expect(closed.sponsorRefund).toBe(50n * P);
    expect(closed.farm.closed).toBe(true);
    expect(closed.farm.paid + closed.farm.refunded).toBe(closed.farm.budget);
    expect(() => percFarmApply(closed.farm, { kind: "reclaim", owner: PERC_FARM_SPONSOR }, 10_100n)).toThrow(/closed/);
  });
  it("cancels before the start with the full stake, no reward, and a smaller total", () => {
    const out = percFarmApply(demo(), { kind: "exit", owner: PERC_FARM_YOU }, 50n);
    expect(out).toMatchObject({ principalReturned: 1000n * P, reward: 0n });
    expect(out.farm.denominator).toBe(9000n * P);
    expect(percFarmClose(out.farm)).toMatchObject({ othersReward: 1000n * P, sponsorRefund: 0n });
  });
  it("refuses late entry, top-ups, a second exit, early reclaim, a stranger's reclaim and going back in time", () => {
    const farm = demo();
    expect(() => percFarmApply(farm, { kind: "join", owner: "late", amount: P }, 100n)).toThrow(/Enrollment has ended/);
    expect(() => percFarmApply(farm, { kind: "join", owner: PERC_FARM_YOU, amount: P }, 60n)).toThrow(/Exit the existing position/);
    const out = percFarmApply(farm, { kind: "exit", owner: PERC_FARM_YOU }, 200n);
    expect(() => percFarmApply(out.farm, { kind: "exit", owner: PERC_FARM_YOU }, 300n)).toThrow(/No open position/);
    expect(() => percFarmApply(out.farm, { kind: "join", owner: PERC_FARM_YOU, amount: P }, 300n)).toThrow(/Enrollment has ended/);
    expect(() => percFarmApply(out.farm, { kind: "reclaim", owner: PERC_FARM_SPONSOR }, 300n)).toThrow(/Wait until/);
    const others = percFarmApply(out.farm, { kind: "exit", owner: PERC_FARM_OTHERS }, 300n);
    expect(() => percFarmApply(others.farm, { kind: "reclaim", owner: PERC_FARM_SPONSOR }, 10_099n)).toThrow(/Wait until/);
    expect(() => percFarmApply(others.farm, { kind: "reclaim", owner: "stranger" }, 10_100n)).toThrow(/Only the original sponsor/);
    expect(() => percFarmApply(out.farm, { kind: "exit", owner: PERC_FARM_OTHERS }, 100n)).toThrow(/back in time/);
    expect(() => percFarmQuote(farm, "nobody", 200n)).toThrow(/No open position/);
  });
  it("keeps the budget whole with fractional stakes", () => {
    const s = percFarmSetup({ budget: "0.000007", others: "2.5", stake: "0.333333" });
    if (!s.ok) throw new Error(s.error);
    const o = percFarmOutlook(s.farm, 3_333n);
    expect(o.reward + o.othersReward + o.sponsorRefund).toBe(7n);
    expect(o.reward).toBeLessThanOrEqual(o.full);
  });
  it("lets you be the only staker", () => {
    const s = percFarmSetup({ budget: "1000", others: "0", stake: "5000" });
    if (!s.ok) throw new Error(s.error);
    expect(percFarmOutlook(s.farm, 10_100n)).toMatchObject({ reward: 1000n * P, othersReward: 0n, sponsorRefund: 0n });
  });
  it("answers bad inputs with a field and a message instead of throwing", () => {
    expect(percFarmSetup({ budget: "", others: "9000", stake: "1000" })).toMatchObject({ ok: false, field: "budget" });
    expect(percFarmSetup({ budget: "0", others: "9000", stake: "1000" })).toMatchObject({ ok: false, field: "budget" });
    expect(percFarmSetup({ budget: "1000", others: "x", stake: "1000" })).toMatchObject({ ok: false, field: "others" });
    expect(percFarmSetup({ budget: "1000", others: "9000", stake: "0" })).toMatchObject({ ok: false, field: "stake" });
    expect(percFarmSetup({ budget: "1000", others: "9000", stake: "5000.000001" })).toMatchObject({ ok: false, field: "stake" });
    expect(percFarmSetup({ budget: "9999999999999", others: "9999999999999", stake: "1" })).toMatchObject({ ok: false, field: "others" });
  });
  it("opens only with a sponsor, a future start and a later end", () => {
    expect(() => percFarmOpen({ sponsor: " ", budget: 1n, start: 10n, end: 20n }, 0n)).toThrow(RangeError);
    expect(() => percFarmOpen({ sponsor: "s", budget: 1n, start: 10n, end: 20n }, 10n)).toThrow(RangeError);
    expect(() => percFarmOpen({ sponsor: "s", budget: 1n, start: 20n, end: 20n }, 0n)).toThrow(RangeError);
    expect(() => percFarmOpen({ sponsor: "s", budget: 0n, start: 10n, end: 20n }, 0n)).toThrow(RangeError);
  });
});
