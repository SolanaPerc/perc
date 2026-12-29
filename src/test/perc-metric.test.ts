// @vitest-environment node
import { describe, expect, it } from "vitest";
import { sha256 } from "@noble/hashes/sha2.js";
import { readFileSync } from "node:fs";
import { PublicKey } from "@solana/web3.js";
import {
  PERC_METRICS, PERC_METRIC_BUILD, PERC_METRIC_LIVE, PERC_METRIC_MIN_MARGIN, PERC_METRIC_POOL, PERC_METRIC_PROGRAM, percMetricByFeed, percMetricPostValue, percHoldersValue, percMetricEvidence, percMetricHex, percMetricId, percMetricNextValue,
  percMetricOpenData, percMetricPostData, percMetricReadFeed, percMetricReadSpec, percMetricSnapshotText, percMetricStep, percMetricTermsProblem, percProfitValue, percVolumeValue,
} from "@/lib/perc-metric";

describe("PERC metric feeds", () => {
  it("are on mainnet with posting switched on by the owner", () => {
    expect(PERC_METRIC_LIVE).toBe(true);
    expect(PERC_METRIC_PROGRAM).toBe("2eeNrUqBaZGMcLQDLDsW9iiNChxEB729XTV9nswtuj7z");
  });
  it("names the build that was tested", () => {
    const so = readFileSync("programs/perc-metric/build/perc_metric.so");
    expect(so.length).toBe(PERC_METRIC_BUILD.bytes);
    expect(percMetricHex(sha256(new Uint8Array(so)))).toBe(PERC_METRIC_BUILD.sha256);
  });
  it("moves one step at most, as the program does", () => {
    // The same numbers as the program's own unit test.
    expect(percMetricStep(1_000_000n, 5_000_000n, 500n)).toBe(1_050_000n);
    expect(percMetricStep(1_000_000n, 10n, 500n)).toBe(950_000n);
    expect(percMetricStep(1_000_000n, 1_020_000n, 500n)).toBe(1_020_000n);
    expect(percMetricStep(1_000_000n, 990_000n, 500n)).toBe(990_000n);
    expect(percMetricStep(10n, 20n, 500n)).toBe(11n);
    expect(percMetricStep(10n, 0n, 500n)).toBe(9n);
    expect(percMetricStep(0n, 5n, 500n)).toBe(1n);
  });
  it("picks the next value inside the step, in whole units", () => {
    const t = { unit: 10_000n, maxMoveBps: 500n };
    expect(percMetricNextValue(t, null, 5_000n)).toBe(5_000n);
    expect(percMetricNextValue(t, 5_000n, 10_000n)).toBe(5_250n);
    expect(percMetricNextValue(t, 5_000n, 100n)).toBe(4_750n);
    expect(percMetricNextValue(t, 5_000n, 5_100n)).toBe(5_100n);
    expect(percMetricNextValue(t, 5_000n, 5_000n)).toBe(5_000n);
    // Never past the step: the posted price is within 5% of the last one.
    for (const [last, target] of [[7n, 1_000n], [333n, 1n], [19n, 21n], [1_000_003n, 5n]] as const) {
      const next = percMetricNextValue(t, last, target);
      expect(percMetricStep(last * t.unit, next * t.unit, t.maxMoveBps)).toBe(next * t.unit);
      expect(next === last ? true : (next > last) === (target > last)).toBe(true);
    }
    expect(() => percMetricNextValue(t, null, 0n)).toThrow();
    expect(() => percMetricNextValue(t, null, 100_000_001n)).toThrow();
  });
  it("gives every metric allowed terms and its own feed", () => {
    const ids = PERC_METRICS.map((m) => percMetricHex(percMetricId(m)));
    expect(new Set(ids).size).toBe(PERC_METRICS.length);
    for (const m of PERC_METRICS) { expect(percMetricTermsProblem(m)).toBeNull(); expect(m.definition).toMatch(/, v[12]\. /); }
    const holders = PERC_METRICS[0]!;
    expect(percMetricHex(percMetricId({ ...holders, maxMoveBps: holders.maxMoveBps + 1n }))).not.toBe(ids[0]);
    expect(percMetricHex(percMetricId({ ...holders, definition: holders.definition + " " }))).not.toBe(ids[0]);
    expect(percMetricTermsProblem({ unit: 0n, maxMoveBps: 1n, minSlots: 1n })).not.toBeNull();
    expect(percMetricTermsProblem({ unit: 1n, maxMoveBps: 2_501n, minSlots: 1n })).not.toBeNull();
    expect(percMetricTermsProblem({ unit: 1n, maxMoveBps: 1n, minSlots: 0n })).not.toBeNull();
  });
  it("encodes the two instructions and reads the two accounts", () => {
    const m = PERC_METRICS[0]!, open = percMetricOpenData(m, 254, 253);
    expect(open.length).toBe(59); expect(open[0]).toBe(0); expect([open[57], open[58]]).toEqual([254, 253]);
    const post = percMetricPostData(5_000n, new Uint8Array(32).fill(7));
    expect(post.length).toBe(41); expect(post[0]).toBe(1); expect(new DataView(post.buffer).getBigUint64(1, true)).toBe(5_000n);
    expect(() => percMetricPostData(0n, new Uint8Array(32))).toThrow(); expect(() => percMetricPostData(1n, new Uint8Array(31))).toThrow();
    const feed = Buffer.alloc(32); feed.writeUInt32LE(0x44454546, 0); feed.writeBigUInt64LE(50_000_000n, 8); feed.writeBigUInt64LE(1n, 16); feed.writeBigUInt64LE(100n, 24);
    expect(percMetricReadFeed(feed)).toEqual({ price: 50_000_000n, conf: 1n, slot: 100n });
    expect(percMetricReadFeed(Buffer.alloc(32))).toBeNull(); expect(percMetricReadFeed(feed.subarray(1))).toBeNull();
    const spec = Buffer.alloc(160); spec.writeUInt32LE(0x50534d50, 0); Buffer.from(percMetricId(m)).copy(spec, 8); spec.writeBigUInt64LE(m.unit, 72); spec.writeBigUInt64LE(m.maxMoveBps, 80); spec.writeBigUInt64LE(m.minSlots, 88); spec.writeBigUInt64LE(3n, 112);
    const read = percMetricReadSpec(spec)!;
    expect(read.id).toBe(percMetricHex(percMetricId(m))); expect([read.unit, read.maxMoveBps, read.minSlots, read.posts]).toEqual([m.unit, m.maxMoveBps, m.minSlots, 3n]);
    expect(percMetricReadSpec(Buffer.alloc(160))).toBeNull();
  });
  it("derives each feed's two addresses from its terms, and finds a metric by its price account", () => {
    const program = new PublicKey(PERC_METRIC_PROGRAM!);
    for (const m of PERC_METRICS) {
      const id = Buffer.from(percMetricId(m));
      expect(PublicKey.findProgramAddressSync([Buffer.from("feed"), id], program)[0].toBase58()).toBe(m.feed);
      expect(PublicKey.findProgramAddressSync([Buffer.from("spec"), id], program)[0].toBase58()).toBe(m.spec);
      expect(percMetricByFeed(m.feed)?.key).toBe(m.key);
    }
    expect(percMetricByFeed("2egvfkeDNvEShcRkRCyWitcm7eR5pRxJaarHyyXRperc")).toBeNull(); expect(percMetricByFeed(null)).toBeNull();
  });
  it("lets every metric move by one unit from its lowest possible value", () => {
    // A number whose one-unit move is larger than its step could never move after its first post.
    const floor = { holders: 100n, volume: 100n, profit: 100n } as const;
    for (const m of PERC_METRICS) { const low = floor[m.key]; expect(percMetricNextValue(m, low, low + 1n)).toBe(low + 1n); expect(percMetricNextValue(m, low + 1n, low)).toBe(low); }
  });
  it("renews the number while its wait runs and steps it once the wait is over", () => {
    const t = { unit: 10_000n, maxMoveBps: 200n, minSlots: 150n };
    expect(percMetricPostValue(t, null, 1_000n, 985n)).toBe(985n);
    expect(percMetricPostValue(t, { posts: 0n, value: 0n, slot: 0n }, 1_000n, 985n)).toBe(985n);
    const spec = { posts: 3n, value: 1_000n, slot: 5_000n };
    expect(percMetricPostValue(t, spec, 5_100n, 1_500n)).toBe(1_000n);
    expect(percMetricPostValue(t, spec, 5_150n, 1_500n)).toBe(1_000n);
    expect(percMetricPostValue(t, spec, 5_151n, 1_500n)).toBe(1_020n);
    expect(percMetricPostValue(t, spec, 9_000n, 990n)).toBe(990n);
    expect(percMetricPostValue(t, spec, 9_000n, 1_000n)).toBe(1_000n);
  });
  it("gives the one-USDC pool a smallest margin it can take an order with", () => {
    expect(PERC_METRIC_POOL).toBe(1_000_000n);
    // The engine lets a pool commit a tenth of its money; an order must fit several times.
    expect(PERC_METRIC_MIN_MARGIN * 10n).toBeLessThanOrEqual(PERC_METRIC_POOL / 10n);
  });
  it("counts holders as token accounts above zero", () => {
    expect(percHoldersValue([5n, 0n, 1n, 0n, 9n])).toBe(3n);
    expect(percHoldersValue([])).toBe(0n);
  });
  it("counts volume in whole dollars of buys and sells, plus one hundred", () => {
    expect(percVolumeValue([])).toBe(100n);
    // 2 units at $59.50 and 0.5 units at $60: $119 + $30 = $149.
    expect(percVolumeValue([{ kind: "buy", qty: 2_000_000n, price: 59_500_000n }, { kind: "sell", qty: 500_000n, price: 60_000_000n }])).toBe(249n);
    expect(percVolumeValue([{ kind: "liq_long", qty: 9_000_000n, price: 60_000_000n }, { kind: "feed", qty: null, price: 60_000_000n }, { kind: "buy", qty: null, price: 1n }])).toBe(100n);
  });
  it("counts the trader result from balances, withdrawals and deposits, floored at a dollar and at one", () => {
    expect(percProfitValue({ balances: [], deposits: [], withdrawals: [] })).toBe(100_000n);
    expect(percProfitValue({ balances: [40_000_000n], deposits: [100_000_000n], withdrawals: [75_500_000n] })).toBe(100_015n);
    expect(percProfitValue({ balances: [10_000_000n], deposits: [100_000_000n], withdrawals: [0n] })).toBe(99_910n);
    // A loss of 50 cents is a dollar down, not nothing.
    expect(percProfitValue({ balances: [99_500_000n], deposits: [100_000_000n], withdrawals: [] })).toBe(99_999n);
    expect(percProfitValue({ balances: [], deposits: [200_000_000_000n], withdrawals: [] })).toBe(1n);
  });
  it("hashes a snapshot the same way whatever order its inputs were given in", () => {
    const a = { metric: "holders" as const, id: "ab", value: "3", at: "2026-12-28T23:00:00Z", slot: "1", inputs: { mint: "x", accounts: ["a", "b"] } };
    const b = { ...a, inputs: { accounts: ["a", "b"], mint: "x" } };
    expect(percMetricSnapshotText(a)).toBe(percMetricSnapshotText(b));
    expect(percMetricHex(percMetricEvidence(a))).toBe(percMetricHex(percMetricEvidence(b)));
    expect(percMetricHex(percMetricEvidence({ ...a, value: "4" }))).not.toBe(percMetricHex(percMetricEvidence(a)));
  });
});
