import { describe, expect, it } from "vitest";
import { PERC_PUMP_FEE_WALLET, PERC_PUMP_ORIGIN, percCoinDetails, percCoinProblem, percCoinSchema, percIsPng } from "@/lib/perc-pump";

const MINT = "So11111111111111111111111111111111111111112", WALLET = "7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB";
const form = { wallet: WALLET, mint: MINT, name: "Percolate", symbol: "PERCO", description: "", x: "", telegram: "", website: "", image: "a".repeat(200) };

describe("PERC pump.fun coins", () => {
  it("lists a coin only when its own key signed, it succeeded and pump.fun pays its creator fees to the fee wallet", () => {
    const ok = { failed: false, signers: [WALLET, MINT], mint: MINT, curveCreator: PERC_PUMP_FEE_WALLET };
    expect(percCoinProblem(ok)).toBeNull();
    expect(percCoinProblem({ ...ok, curveCreator: WALLET })).toMatch(/fee wallet/);
    expect(percCoinProblem({ ...ok, curveCreator: null })).toMatch(/not on pump.fun/);
    expect(percCoinProblem({ ...ok, signers: [WALLET] })).toMatch(/did not create/);
    expect(percCoinProblem({ ...ok, failed: true })).toMatch(/failed/);
  });
  it("accepts a plain coin and refuses bad tickers and links", () => {
    expect(percCoinSchema.safeParse(form).success).toBe(true);
    expect(percCoinSchema.safeParse({ ...form, symbol: "TOO LONG TICKER" }).success).toBe(false);
    expect(percCoinSchema.safeParse({ ...form, name: "x".repeat(33) }).success).toBe(false);
    expect(percCoinSchema.safeParse({ ...form, x: "http://x.com/a" }).success).toBe(false);
    expect(percCoinSchema.safeParse({ ...form, x: "https://evil.example/a" }).success).toBe(false);
    expect(percCoinSchema.safeParse({ ...form, x: "https://x.com/a", telegram: "https://t.me/a", website: "https://a.example" }).success).toBe(true);
  });
  it("serves details that point at the live picture and only the links given", () => {
    const d = percCoinDetails(MINT, { name: "Percolate", symbol: "PERCO", description: "d", x_url: "https://x.com/a", telegram_url: null, website_url: null });
    expect(d["image"]).toBe(`${PERC_PUMP_ORIGIN}/api/public/perc-coin/${MINT}/image`);
    expect(d["twitter"]).toBe("https://x.com/a");
    expect("telegram" in d).toBe(false);
  });
  it("recognises a PNG by its first bytes", () => {
    const png = new Uint8Array(40); png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(percIsPng(png)).toBe(true);
    expect(percIsPng(new Uint8Array(40))).toBe(false);
  });
});
