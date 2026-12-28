// @vitest-environment node
// PERC's market-launch guard: the rules a launch must satisfy, the transaction they build, and the engine's
// stale-price band a launch must start above. This file depends only on the public client modules
// (`perp-launch.ts`, `perp-launch-tx.ts`) and the vendored engine client, so it runs in the public repository.
// The server-side market reader is tested separately in `perp-launch.test.ts`, which is not part of the public export.
import { describe, expect, it } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import { PERC_FEES_BPS, PERC_LEVERAGES, PERC_LEVERAGE_MEASURED, PERC_PROGRAM, percBriefSchema, percDollar, percMarketStalePriceRisk, percMemo, percMemoRead, percParams, percParamsProblem, percStalePriceBand, percStalePriceProblem, percUnits, type PercBrief } from "@/lib/perp-launch";
import { createAssociatedTokenAccountIdempotentInstruction, createInitializeMint2Instruction, createMintToInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { percCreateMarket, percInitDex, percInitMint, percLaunchTransaction, percMintTo, percOpenHolder } from "@/lib/perp-launch-tx";

const brief: PercBrief = { name: "Dog Wif Hat", symbol: "WIF", price: 1.5, leverage: 10, feeBps: 10 };
// the engine's own client, loaded without type checking (it is vendored unchanged)
const enginePath = "../../programs/pumpfolio-perps/client/lean/instructions.ts";

describe("PERC market rules", () => {
  it("10x means 10% to open, 5% to stay open, 0.5% price steps and a 1% liquidation fee", () => {
    expect(percParams(brief)).toMatchObject({ initPrice: 1_500_000n, imBps: 1000n, mmBps: 500n, maxMoveBps: 50n, liqFeeBps: 100n, tradeFeeBps: 10n });
  });
  it("100x is an offered launch choice with 1% opening and 0.5% maintenance margin", () => {
    expect(percBriefSchema.parse({ ...brief, leverage: 100 }).leverage).toBe(100);
    expect(percParams({ ...brief, leverage: 100 })).toMatchObject({ imBps: 100n, mmBps: 50n, maxMoveBps: 5n, liqFeeBps: 10n });
  });
  it("500x is not offered: no order filled on a 500x market when it was measured", () => {
    expect(PERC_LEVERAGES).toEqual([2, 5, 10, 20, 100]);
    expect(() => percBriefSchema.parse({ ...brief, leverage: 500 })).toThrow();
  });
  it("states the leverage a trader could really open, below each market's maximum", () => {
    for (const [max, m] of Object.entries(PERC_LEVERAGE_MEASURED)) expect(m!.opens).toBeLessThan(Number(max));
    expect(PERC_LEVERAGE_MEASURED[100]).toEqual({ opens: 78.5, roundTripPct: 27.3 });
  });
  it("every offered leverage and fee passes the engine's checks", async () => {
    const engine = await import(/* @vite-ignore */ enginePath);
    for (const leverage of PERC_LEVERAGES) for (const feeBps of PERC_FEES_BPS) {
      const p = percParams({ ...brief, leverage, feeBps });
      expect(percParamsProblem(p)).toBeNull();
      expect(engine.marketParamsProblem({ ...p, rewardRecipient: Keypair.generate().publicKey })).toBeNull();
    }
  });
  it("refuses settings the engine would refuse", () => {
    expect(percParamsProblem({ ...percParams(brief), mmBps: 1000n })).not.toBeNull();
    expect(percParamsProblem({ ...percParams(brief), maxMoveBps: 400n })).not.toBeNull();
  });
  it("refuses a bad name, ticker, leverage or price", () => {
    expect(percBriefSchema.safeParse({ ...brief, symbol: "wif" }).success).toBe(false);
    expect(percBriefSchema.safeParse({ ...brief, name: "a:b" }).success).toBe(false);
    expect(percBriefSchema.safeParse({ ...brief, leverage: 50 }).success).toBe(false);
    expect(percBriefSchema.safeParse({ ...brief, price: 0 }).success).toBe(false);
    expect(percBriefSchema.safeParse(brief).success).toBe(true);
  });
  it("the launch note round-trips and rejects anything else", () => {
    expect(percMemoRead(percMemo(brief))).toEqual({ name: "Dog Wif Hat", symbol: "WIF" });
    expect(percMemoRead("perc:1:WIF:Dog:Hat")).toBeNull();
    expect(percMemoRead("hello")).toBeNull();
  });
  it("prints engine amounts", () => { expect(percUnits(1_500_000n)).toBe("1.5"); expect(percUnits("1000000000000")).toBe("1,000,000"); });
});

describe("PERC launch transaction", () => {
  const payer = Keypair.generate().publicKey, mint = Keypair.generate().publicKey, dex = Keypair.generate().publicKey, market = Keypair.generate().publicKey;
  it("matches the engine's own client and the token library byte for byte", async () => {
    const engine = await import(/* @vite-ignore */ enginePath), program = new PublicKey(PERC_PROGRAM);
    type Ix = { keys: { pubkey: PublicKey; isSigner: boolean; isWritable: boolean }[]; data: Uint8Array };
    const flat = (i: Ix) => `${Buffer.from(i.data).toString("hex")} ${i.keys.map((k) => `${k.pubkey.toBase58()}${k.isSigner ? "S" : ""}${k.isWritable ? "W" : ""}`).join(",")}`;
    const same = (a: Ix, b: Ix) => expect(flat(a)).toBe(flat(b));
    const holder = getAssociatedTokenAddressSync(mint, payer);
    same(percInitMint(mint, payer), createInitializeMint2Instruction(mint, 6, payer, null));
    same(percOpenHolder(payer, mint), createAssociatedTokenAccountIdempotentInstruction(payer, holder, payer, mint));
    same(percMintTo(mint, payer, 123n), createMintToInstruction(mint, holder, payer, 123n));
    same(percInitDex({ dex, payer, mint }), engine.initDex(program, { dex, admin: payer, mint, decimals: 6 }));
    same(percCreateMarket({ dex, market, mint, launcher: payer, params: percParams(brief) }), engine.createMarket(program, { dex, market, mint, oracleAuth: payer, params: { ...percParams(brief), rewardRecipient: payer } }));
  });
  it("fits one transaction with the longest name and ticker, signed by the wallet and the three new accounts", () => {
    const tx = percLaunchTransaction({ ...brief, name: "N".repeat(28), symbol: "ABCDEFGHIJ" }, { payer, mint, dex, market }, { mint: 1, dex: 1, market: 1 }, PublicKey.default.toBase58());
    const message = tx.compileMessage();
    expect(message.header.numRequiredSignatures).toBe(4);
    expect(message.serialize().length + 1 + 4 * 64).toBeLessThanOrEqual(1232);
    expect(tx.instructions.filter((i) => i.programId.toBase58() === PERC_PROGRAM)).toHaveLength(2);
  });
});

describe("the engine's stale-price band", () => {
  const payer = Keypair.generate().publicKey, mint = Keypair.generate().publicKey, dex = Keypair.generate().publicKey, market = Keypair.generate().publicKey;
  it("puts the frozen and held limits at 10000/step and 20000/step units", () => {
    expect(percStalePriceBand(50n)).toEqual({ frozen: 200n, held: 400n });
    expect(percStalePriceBand(5n)).toEqual({ frozen: 2000n, held: 4000n });
  });
  it("refuses a 10x market starting below $0.0004 and accepts one at or above it", () => {
    expect(percStalePriceProblem(percParams({ ...brief, price: 0.0003 }))).toContain("stale-price band");
    expect(percStalePriceProblem(percParams({ ...brief, price: 0.0004 }))).toBeNull();
    expect(percStalePriceProblem(percParams({ ...brief, price: 0.000001 }))).toContain("frozen-price limit");
  });
  it("refuses a 100x market below $0.004", () => {
    expect(percStalePriceProblem(percParams({ ...brief, leverage: 100, price: 0.003 }))).not.toBeNull();
    expect(percStalePriceProblem(percParams({ ...brief, leverage: 100, price: 0.004 }))).toBeNull();
  });
  it("says nothing about a market far above the band", () => {
    expect(percStalePriceProblem(percParams(brief))).toBeNull();
  });
  it("reads a live market's risk from its own price and step", () => {
    expect(percMarketStalePriceRisk({ price: "150", stepBps: 50 })).toBe("frozen");
    expect(percMarketStalePriceRisk({ price: "300", stepBps: 50 })).toBe("held");
    expect(percMarketStalePriceRisk({ price: "59060195", stepBps: 50 })).toBeNull();
  });
  it("names a band limit in dollars", () => {
    expect(percDollar(400n)).toBe("$0.0004");
  });
  it("the launch builder refuses a market inside the band", () => {
    expect(() => percCreateMarket({ dex, market, mint, launcher: payer, params: percParams({ ...brief, price: 0.0003 }) })).toThrow(/stale-price band/);
    expect(() => percCreateMarket({ dex, market, mint, launcher: payer, params: percParams(brief) })).not.toThrow();
  });
});
