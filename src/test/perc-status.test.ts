import { describe, expect, it } from "vitest";
import { PERC_STATUS_KEEPER_LATE_SECONDS, percFeedsLevel, percKeeperLevel, percSignatureShape, percStatusOverall, type PercStatusReading } from "@/lib/perc-status";

const now = Date.parse("2026-12-28T05:00:00Z"), ago = (s: number) => new Date(now - s * 1000).toISOString();
const good: PercStatusReading = { solana: { reachable: true, slot: 1, ms: 40 }, database: { reachable: true }, keeper: { enabled: true, lastCheckAt: ago(60), failedChecks24h: 0, unsettled: 0 }, feeds: [{ state: "fresh" }] };

describe("status rules", () => {
  it("is ok only when every part was read and is healthy", () => { expect(percStatusOverall(good, now)).toBe("ok"); });
  it("never reports ok for something that was not read", () => {
    expect(percStatusOverall({ ...good, solana: null }, now)).toBe("unknown");
    expect(percStatusOverall({ ...good, feeds: null }, now)).toBe("unknown");
    expect(percKeeperLevel({ ...good.keeper, enabled: null }, now)).toBe("unknown");
    expect(percKeeperLevel({ ...good.keeper, lastCheckAt: null }, now)).toBe("unknown");
    expect(percFeedsLevel([{ state: "fresh" }, { state: "unread" }])).toBe("unknown");
  });
  it("reports the worst known part", () => {
    expect(percStatusOverall({ ...good, solana: { reachable: false, slot: null, ms: null } }, now)).toBe("down");
    expect(percStatusOverall({ ...good, database: { reachable: false }, feeds: null }, now)).toBe("down");
    expect(percStatusOverall({ ...good, feeds: [{ state: "fresh" }, { state: "onorder" }] }, now)).toBe("ok");
    expect(percStatusOverall({ ...good, feeds: [{ state: "stale" }] }, now)).toBe("degraded");
  });
  it("calls the runner late, failing or switched off", () => {
    expect(percKeeperLevel({ ...good.keeper, lastCheckAt: ago(PERC_STATUS_KEEPER_LATE_SECONDS + 1) }, now)).toBe("degraded");
    expect(percKeeperLevel({ ...good.keeper, lastCheckAt: ago(PERC_STATUS_KEEPER_LATE_SECONDS - 1) }, now)).toBe("ok");
    expect(percKeeperLevel({ ...good.keeper, failedChecks24h: 1 }, now)).toBe("degraded");
    expect(percKeeperLevel({ ...good.keeper, unsettled: 1 }, now)).toBe("degraded");
    expect(percKeeperLevel({ ...good.keeper, enabled: false }, now)).toBe("down");
  });
  it("accepts only signature-shaped text", () => {
    expect(percSignatureShape("5313m3ujjtjEVcdHwmRZZmzCSixpEuoatbK9KKBC5KVF1XwX1FN1StbGFyzduSwsBY6DhtndwyXX2aYgDZ76zUUX")).toBe(true);
    expect(percSignatureShape("abc")).toBe(false);
    expect(percSignatureShape("0".repeat(88))).toBe(false);
  });
});
