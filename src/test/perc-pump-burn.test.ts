import { describe, expect, it } from "vitest";
import { PERC_BURN_COIN } from "@/lib/perp-fees";
import { PERC_PUMP_ACCOUNT_RENT, PERC_PUMP_MAX_BUY, PERC_PUMP_MAX_FEE, PERC_PUMP_MIN_UNITS, PERC_PUMP_RESERVE, PERC_PUMP_SOL, percPumpMoveProblem, percPumpNext, percPumpProblem, percPumpQuoteRead } from "@/lib/perc-pump-burn";

describe("pump.fun fee buy-and-burn rules", () => {
  it("burns held PERC first, then spends only SOL above the reserve, then collects fees from 0.05 SOL up", () => {
    expect(percPumpNext({ lamports: 10n ** 9n, perc: 7n, curve: 10n ** 9n, pool: 0n })).toEqual({ kind: "burn", units: 7n });
    expect(percPumpNext({ lamports: PERC_PUMP_RESERVE + PERC_PUMP_MIN_UNITS, perc: 0n, curve: 10n ** 9n, pool: 0n })).toEqual({ kind: "buy", units: PERC_PUMP_MIN_UNITS });
    expect(percPumpNext({ lamports: PERC_PUMP_RESERVE + PERC_PUMP_MIN_UNITS - 1n, perc: 0n, curve: 30_000_000n, pool: 20_000_000n })).toEqual({ kind: "claim", units: 50_000_000n, curve: 30_000_000n, pool: 20_000_000n });
    expect(percPumpNext({ lamports: 100n * 10n ** 9n, perc: 0n, curve: 0n, pool: 0n })).toEqual({ kind: "buy", units: PERC_PUMP_MAX_BUY });
    expect(percPumpNext({ lamports: PERC_PUMP_RESERVE, perc: 0n, curve: 49_999_999n, pool: 0n })).toBeNull();
    expect(percPumpNext({ lamports: 1n, perc: 0n, curve: -5n, pool: 0n })).toBeNull();
  });
  it("stops while switched off, off mainnet or without SOL for network fees", () => {
    expect(percPumpProblem({ enabled: false, real: true, lamports: 10n ** 9n })).toMatch(/switched off/);
    expect(percPumpProblem({ enabled: true, real: false, lamports: 10n ** 9n })).toMatch(/mainnet/);
    expect(percPumpProblem({ enabled: true, real: true, lamports: 1n })).toMatch(/network fees/);
    expect(percPumpProblem({ enabled: true, real: true, lamports: 10n ** 7n })).toBeNull();
  });
  it("accepts only a quote for exactly that SOL into PERC within the slippage and price-move limits", () => {
    const q = { inputMint: PERC_PUMP_SOL, outputMint: PERC_BURN_COIN, swapMode: "ExactIn", slippageBps: 100, inAmount: "1000", outAmount: "10000", otherAmountThreshold: "9900", priceImpactPct: "0.01" };
    expect(percPumpQuoteRead(q, 1000n)).toEqual({ expected: 10000n, atLeast: 9900n });
    expect(percPumpQuoteRead(q, 1001n)).toBeNull();
    expect(percPumpQuoteRead({ ...q, outputMint: PERC_PUMP_SOL }, 1000n)).toBeNull();
    expect(percPumpQuoteRead({ ...q, otherAmountThreshold: "9000" }, 1000n)).toBeNull();
    expect(percPumpQuoteRead({ ...q, priceImpactPct: "0.2" }, 1000n)).toBeNull();
    expect(percPumpQuoteRead({ ...q, slippageBps: 500 }, 1000n)).toBeNull();
  });
  it("lets a transaction through only when the wallet moves exactly as its step allows", () => {
    const b = { lamports: 10n ** 9n, perc: 0n };
    const claim = { kind: "claim" as const, units: 10n ** 8n, curve: 10n ** 8n, pool: 0n };
    expect(percPumpMoveProblem(claim, b, { lamports: b.lamports + 10n ** 8n - 5_000n, perc: 0n })).toBeNull();
    expect(percPumpMoveProblem(claim, b, { lamports: b.lamports + 10n ** 8n - PERC_PUMP_MAX_FEE - 1n, perc: 0n })).toMatch(/collection/);
    expect(percPumpMoveProblem(claim, b, { lamports: b.lamports + 10n ** 8n, perc: 1n })).toMatch(/collection/);
    const buy = { kind: "buy" as const, units: 5n * 10n ** 8n };
    expect(percPumpMoveProblem(buy, b, { lamports: b.lamports - buy.units - 5_000n - PERC_PUMP_ACCOUNT_RENT, perc: 100n }, { atLeast: 99n, newAccounts: 1 })).toBeNull();
    expect(percPumpMoveProblem(buy, b, { lamports: b.lamports - buy.units - 5_000n - PERC_PUMP_ACCOUNT_RENT, perc: 100n }, { atLeast: 99n })).toMatch(/exactly/);
    expect(percPumpMoveProblem(buy, b, { lamports: b.lamports - buy.units - 5_000n, perc: 98n }, { atLeast: 99n })).toMatch(/less PERC/);
    expect(percPumpMoveProblem(buy, b, { lamports: b.lamports - buy.units - 5_000n, perc: 100n })).toMatch(/less PERC/);
    const burn = { kind: "burn" as const, units: 100n }, h = { lamports: b.lamports, perc: 100n };
    expect(percPumpMoveProblem(burn, h, { lamports: h.lamports - 5_000n, perc: 0n })).toBeNull();
    expect(percPumpMoveProblem(burn, h, { lamports: h.lamports - 5_000n, perc: 1n })).toMatch(/exactly/);
    expect(percPumpMoveProblem(burn, h, { lamports: h.lamports - PERC_PUMP_MAX_FEE - 1n, perc: 0n })).toMatch(/more SOL/);
  });
});
