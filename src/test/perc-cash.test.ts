// @vitest-environment node
import { describe, expect, it } from "vitest";
import fixture from "./fixtures/perc-cash-txs.json";
import { percCashRead, type PercTxJson } from "@/lib/perp-activity";
import { PERC_PROJECT_WALLETS, percPoolResult } from "@/lib/perc-analytics";
import { percApiPool, type PercApiRow } from "@/lib/perc-api";

const dex = fixture.dex, txs = fixture.txs as unknown as { signature: string; tx: PercTxJson }[];
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", TRADER = "9i8o8YLf9anPuCX3EoAtf9xsdo8cCgSZJyysDfcPuYGi", ACCOUNT = "AsSH5NoHiy4EVma6LwaAS7nXgtJYrG4ZGHHtHXscPtHL";

describe("deposits and withdrawals read from real mainnet transactions", () => {
  it("reads the first market's 2 USDC deposit", () => {
    expect(percCashRead(txs[0]!.tx, dex)).toEqual([{ idx: 3, kind: "deposit", wallet: TRADER, account: ACCOUNT, coin: USDC, units: 2_000_000n }]);
  });
  it("reads the 1.95792 USDC withdrawal the test receipts state", () => {
    expect(percCashRead(txs[1]!.tx, dex)).toEqual([{ idx: 1, kind: "withdraw", wallet: TRADER, account: ACCOUNT, coin: USDC, units: 1_957_920n }]);
  });
  it("reads nothing for another exchange, a failed transaction or no transaction", () => {
    expect(percCashRead(txs[0]!.tx, "7D5agcqqMKGGNaUm6msEXLJGE8MAEJmmXqcksZqztKVt")).toEqual([]);
    expect(percCashRead({ ...txs[0]!.tx!, meta: { ...txs[0]!.tx!.meta!, err: { InstructionError: [0, "Custom"] } } }, dex)).toEqual([]);
    expect(percCashRead(null, dex)).toEqual([]);
  });
  it("takes the amount from the transfer the engine made, not only from what the instruction named", () => {
    const tx = structuredClone(txs[1]!.tx!);
    tx.meta!.innerInstructions = [];
    expect(percCashRead(tx, dex)[0]?.units).toBe(1_957_920n); // falls back to the named amount when no transfer is visible
  });
});

describe("pool result and own-test wallets", () => {
  it("is what the pool holds minus the owner's net deposits", () => {
    expect(percPoolResult({ balance: 100_750_000n, deposited: 100_000_000n, withdrawn: 0n, complete: true })).toBe(750_000n);
    expect(percPoolResult({ balance: 60_000_000n, deposited: 100_000_000n, withdrawn: 30_000_000n, complete: true })).toBe(-10_000_000n);
  });
  it("gives no figure while the history is not fully read or a part is missing", () => {
    expect(percPoolResult({ balance: 100_750_000n, deposited: 100_000_000n, withdrawn: 0n, complete: false })).toBeNull();
    expect(percPoolResult({ balance: null, deposited: 100_000_000n, withdrawn: 0n, complete: true })).toBeNull();
    expect(percPoolResult({ balance: 1n, deposited: null, withdrawn: 0n, complete: true })).toBeNull();
  });
  it("lists the wallets of the published test receipts, each once", () => {
    expect(PERC_PROJECT_WALLETS).toContain(TRADER);
    expect(new Set(PERC_PROJECT_WALLETS).size).toBe(PERC_PROJECT_WALLETS.length);
  });
  it("states a pool's result and unclaimed fees only when they were read", () => {
    const row: PercApiRow = { market: "M", dex, coin: USDC, launcher: "L", name: "Solana", symbol: "SOL", signature: "s", confirmed_at: "2026-12-27T17:00:00Z", fee_destination: "dev", underlying: null, adapter_cfg: "c", amm_ctx: "r", lp_portfolio: "P", feed: "F" };
    const read = { engine: null, feed: null, pool: { capital: 100_750_000n, lockedMargin: 0n, long: null, size: 0n }, fees: 12_345n };
    const full = percApiPool(row, read, "https://x", { deposited: 100_000_000n, withdrawn: 0n, complete: true });
    expect(full).toMatchObject({ feesUnclaimed: "0.012345", ownerDeposited: "100.000000", ownerWithdrawn: "0.000000", resultSinceLaunch: "0.750000" });
    const partial = percApiPool(row, { ...read, fees: null }, "https://x", { deposited: 100_000_000n, withdrawn: 0n, complete: false });
    expect(partial).toMatchObject({ feesUnclaimed: null, ownerDeposited: null, ownerWithdrawn: null, resultSinceLaunch: null });
    expect(percApiPool(row, read, "https://x", { deposited: 101_000_000n, withdrawn: 0n, complete: true }).resultSinceLaunch).toBe("-0.250000");
  });
});
