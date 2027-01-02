import { describe, expect, it } from "vitest";
import { PublicKey } from "@solana/web3.js";
import { PERC_FARM_PROGRAM, percBase58, percFarmPhase, percFarmPositionRead, percFarmRead, percFarmSpan } from "@/lib/perc-farm-chain";

function farm(over: Partial<Record<"budget" | "start" | "end" | "denominator" | "outstanding" | "reserve", bigint>> = {}, closed = 0) {
  const b = new Uint8Array(97), v = new DataView(b.buffer);
  b.set(new TextEncoder().encode("PERCFARM")); b.fill(7, 8, 40);
  const f = { budget: 100n, start: 500n, end: 600n, denominator: 40n, outstanding: 40n, reserve: 100n, ...over };
  [9n, f.budget, f.start, f.end, f.denominator, f.outstanding, f.reserve].forEach((n, i) => v.setBigUint64(40 + i * 8, n, true));
  b[96] = closed;
  return b;
}

describe("percFarmRead", () => {
  it("reads every field of a round", () => {
    const f = percFarmRead(farm())!;
    expect([f.id, f.budget, f.start, f.end, f.denominator, f.outstanding, f.reserve, f.closed]).toEqual([9n, 100n, 500n, 600n, 40n, 40n, 100n, false]);
    expect([...f.sponsor]).toEqual(Array(32).fill(7));
  });
  it("refuses bytes that are not a round", () => {
    expect(percFarmRead(new Uint8Array(97))).toBeNull();
    expect(percFarmRead(farm().slice(0, 96))).toBeNull();
    expect(percFarmRead(farm({}, 2))).toBeNull();
  });
  it("refuses a round the program itself would refuse", () => {
    expect(percFarmRead(farm({ start: 600n, end: 600n }))).toBeNull();
    expect(percFarmRead(farm({ reserve: 101n }))).toBeNull();
    expect(percFarmRead(farm({ outstanding: 41n }))).toBeNull();
    expect(percFarmRead(farm({}, 1))).toBeNull();
    expect(percFarmRead(farm({ outstanding: 0n, reserve: 0n }, 1))?.closed).toBe(true);
  });
});

describe("percFarmPositionRead", () => {
  const pos = (stake: bigint) => { const b = new Uint8Array(80); b.set(new TextEncoder().encode("PERCPOS1")); b.fill(1, 8, 40); b.fill(2, 40, 72); new DataView(b.buffer).setBigUint64(72, stake, true); return b; };
  it("reads a stake and refuses an empty or foreign record", () => {
    expect(percFarmPositionRead(pos(30n))?.stake).toBe(30n);
    expect(percFarmPositionRead(pos(0n))).toBeNull();
    expect(percFarmPositionRead(new Uint8Array(80))).toBeNull();
  });
});

describe("percFarmPhase", () => {
  it("opens joining before the start, runs until the end, then ends", () => {
    const f = { start: 500n, end: 600n, closed: false };
    expect([499n, 500n, 599n, 600n].map((s) => percFarmPhase(f, s))).toEqual(["joining", "running", "running", "ended"]);
    expect(percFarmPhase({ ...f, closed: true }, 1n)).toBe("closed");
  });
});

describe("percBase58", () => {
  it("writes the same address as the Solana library, leading zeros included", () => {
    for (const text of [PERC_FARM_PROGRAM, "11111111111111111111111111111111", "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"]) expect(percBase58(new PublicKey(text).toBytes())).toBe(text);
  });
});

describe("percFarmSpan", () => {
  it("turns slots into an estimated time at the measured length of a slot", () => {
    expect(percFarmSpan(0n)).toBe("now");
    expect(percFarmSpan(9_000n)).toBe("about 32 min");
    expect(percFarmSpan(216_000n)).toBe("about 13 hours");
    expect(percFarmSpan(216_000n * 7n)).toBe("about 4 days");
  });
});

import { PERC_FARM_SHOWN, percFarmListFor } from "@/lib/perc-farm-chain";
describe("a wallet always sees its own rounds, whatever their rank", () => {
  const rounds = Array.from({ length: 45 }, (_, i) => ({ address: `r${String(i).padStart(2, "0")}`, budget: String(1000 - i), closed: false }));
  it("lists the largest budgets and says how many are left out", () => {
    const l = percFarmListFor(rounds, []); expect(l.rounds).toHaveLength(PERC_FARM_SHOWN); expect(l.hidden).toBe(15); expect(l.rounds[0]!.address).toBe("r00");
  });
  it("adds a round ranked 31st or lower when the wallet has a stake in it, first in the list", () => {
    const l = percFarmListFor(rounds, ["r44", "r02"]);
    expect(l.rounds.slice(0, 2).map((r) => r.address).sort()).toEqual(["r02", "r44"]); expect(l.rounds).toHaveLength(PERC_FARM_SHOWN + 1); expect(l.hidden).toBe(14);
  });
  it("another wallet's list does not carry the first wallet's rounds", () => {
    expect(percFarmListFor(rounds, []).rounds.some((r) => r.address === "r44")).toBe(false);
  });
  it("keeps a wallet's stake in a closed or ended round visible, after open rounds of others", () => {
    const withClosed = [...rounds, { address: "old", budget: "1", closed: true }], l = percFarmListFor(withClosed, ["old"]);
    expect(l.rounds[0]!.address).toBe("old");
  });
  it("reports a stake whose round could not be read instead of dropping it", () => {
    expect(percFarmListFor(rounds, ["gone"]).orphans).toEqual(["gone"]);
  });
  it("order is stable across refreshes for equal budgets", () => {
    const same = [{ address: "b", budget: "5", closed: false }, { address: "a", budget: "5", closed: false }];
    expect(percFarmListFor(same, []).rounds.map((r) => r.address)).toEqual(["a", "b"]); expect(percFarmListFor([...same].reverse(), []).rounds.map((r) => r.address)).toEqual(["a", "b"]);
  });
});
