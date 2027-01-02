import { describe, expect, it } from "vitest";
import { PERC_CLOSE_ONLY_WORDS, PERC_STATUS_KEEPER_LATE_SECONDS, percFeedsLevel, percKeeperLevel, percMarketReadiness, percSignatureShape, percStatusOverall, percStatusReasons, type PercStatusParts, type PercStatusReading } from "@/lib/perc-status";
import { PERC_OLD_ENGINE_CLOSING } from "@/lib/perc-old-engine";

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
  it("is not all green while a number market only closes, or while its number was not read", () => {
    expect(percFeedsLevel([{ state: "fresh" }, { state: "onorder", number: { opens: true } }])).toBe("ok");
    expect(percFeedsLevel([{ state: "fresh" }, { state: "onorder", number: { opens: false } }])).toBe("degraded");
    expect(percFeedsLevel([{ state: "fresh" }, { state: "onorder", number: null }])).toBe("unknown");
  });
  it("says close and withdraw only on a number market that opens nothing, whatever the age of its price account", () => {
    for (const state of ["fresh", "onorder"] as const) {
      const r = percMarketReadiness(state, { opens: false, offBps: 1870 }, false);
      expect(r.orders).toBe(PERC_CLOSE_ONLY_WORDS);
      expect(r.exits).toMatch(/^Can be sent/);
      expect(r.next).toMatch(/18\.7% from the newest reading/);
      expect(percMarketReadiness(state, null, false).orders).toBe("Not known");
      expect(percMarketReadiness(state, { opens: true, offBps: 40 }, false)).toEqual(state === "fresh" ? percMarketReadiness("fresh", undefined, false) : { ...percMarketReadiness("onorder", undefined, false), next: "The number is read again for each order. If it cannot be read, only closing, reducing and withdrawing are built." });
    }
    expect(percMarketReadiness("unread", { opens: false }, false).orders).toBe("Not known");
  });
  it("names no new order on any market while the first engine closes, and keeps the way out", () => {
    for (const state of ["fresh", "onorder", "stale", "unread"] as const) for (const number of [undefined, null, { opens: true, offBps: 40 }]) {
      const open = percMarketReadiness(state, number, false), r = percMarketReadiness(state, number, true);
      expect(r.orders).toBe(PERC_CLOSE_ONLY_WORDS); expect(r.exits).toBe(open.exits); expect(percMarketReadiness(state, number)).toEqual(r);
    }
  });
  it("says why it is not all green, and says nothing when it is", () => {
    const fine: PercStatusParts = { database: { state: "ok" }, solana: { state: "ok" }, liquidationRunner: { state: "ok", failedChecks24h: 0, unsettledTransactions: 0 }, priceFeeds: { feeds: [{ name: "SOL / USDC", state: "fresh" }, { name: "VOLUME / USDC", state: "onorder", number: { opens: true } }] } };
    expect(percStatusReasons(fine, true, false)).toEqual([]);
    expect(percStatusReasons({ ...fine, priceFeeds: { feeds: [{ name: "SOL / USDC", state: "stale" }, { name: "VOLUME / USDC", state: "onorder", number: { opens: false } }, { name: "PNL / USDC", state: "onorder", number: null }] } }, true, false)).toEqual(["SOL / USDC: waiting for a fresh price.", "VOLUME / USDC: close and withdraw only.", "PNL / USDC: not read."]);
    expect(percStatusReasons({ ...fine, priceFeeds: { feeds: [{ name: "SOL / USDC", state: "stale" }, { name: "A / B", state: "onorder", number: { opens: false } }, { name: "C / D", state: "onorder", number: { opens: false } }] } }, false, false)).toEqual(["1 market: waiting for a fresh price.", "2 markets: close and withdraw only."]);
    expect(percStatusReasons({ ...fine, liquidationRunner: { state: "degraded", failedChecks24h: 1, unsettledTransactions: 0 } }, true, false)).toEqual(["1 liquidation check failed in 24 hours."]);
    expect(percStatusReasons({ ...fine, liquidationRunner: { state: "degraded", failedChecks24h: 0, unsettledTransactions: 0 } }, true, false)).toEqual(["The last liquidation check is over 15 minutes old."]);
    expect(percStatusReasons({ ...fine, database: { state: "down" }, solana: { state: "down" }, priceFeeds: { feeds: null } })).toEqual(["The saved records could not be read.", "Solana did not answer.", "The market prices were not read."]);
  });
  it("says close and withdraw only for all markets while the first engine closes, as the table below it does", () => {
    const s: PercStatusParts = { database: { state: "ok" }, solana: { state: "ok" }, liquidationRunner: { state: "ok", failedChecks24h: 0, unsettledTransactions: 0 }, priceFeeds: { feeds: [{ name: "SOL / USDC", state: "fresh" }, { name: "BTC / USDC", state: "stale" }, { name: "VOLUME / USDC", state: "onorder", number: { opens: false } }] } };
    expect(percStatusReasons(s, true, true)).toEqual(["BTC / USDC: waiting for a fresh price.", "All 3 markets: close and withdraw only."]); expect(percStatusReasons(s, false, true)).toEqual(["1 market: waiting for a fresh price.", "All 3 markets: close and withdraw only."]);
    expect(percStatusReasons(s)).toEqual(percStatusReasons(s, true, PERC_OLD_ENGINE_CLOSING)); expect(percStatusReasons({ ...s, priceFeeds: { feeds: [s.priceFeeds.feeds![0]!] } }, true, true)).toEqual(["SOL / USDC: close and withdraw only."]); expect(percStatusReasons({ ...s, priceFeeds: { feeds: [] } }, true, true)).toEqual([]);
  });
  it("accepts only signature-shaped text", () => {
    expect(percSignatureShape("5313m3ujjtjEVcdHwmRZZmzCSixpEuoatbK9KKBC5KVF1XwX1FN1StbGFyzduSwsBY6DhtndwyXX2aYgDZ76zUUX")).toBe(true);
    expect(percSignatureShape("abc")).toBe(false);
    expect(percSignatureShape("0".repeat(88))).toBe(false);
  });
});
