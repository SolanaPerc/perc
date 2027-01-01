// @vitest-environment node
import { VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { SWAP_SEEDS, swapCoinRead, swapMove, swapOrderRead, swapPrice, swapShort, swapTyped, swapUnits, swapWarnings } from "@/lib/perc-swap";
import { swapApi } from "@/lib/perc-swap-api";
import { swapBase58 } from "@/lib/perc-swap-check";
import { SwapStop, swapGo, swapSettle, type SwapSent } from "@/lib/perc-swap-run";
import { orderOf, pretendSolana, swapCase, type SwapCase } from "./perc-swap-kit";

/* What a hostile, wrong or silent answer from outside may do to a visitor: nothing that the page did not say. */
const SIG = "5".repeat(87), OWN = swapBase58(new Uint8Array(64).fill(7)), OTHER = "CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH";
const sign = (tx: VersionedTransaction, wallet: string) => { tx.signatures[tx.message.staticAccountKeys.findIndex((k) => k.toBase58() === wallet)] = new Uint8Array(64).fill(7); return tx; };
function press(c: SwapCase, answer: unknown | (() => Promise<unknown>), o: { order?: object; places?: { from: number; to: number }; hang?: boolean; set?: Partial<ReturnType<typeof pretendSolana>["set"]> } = {}) {
  const sol = pretendSolana(c), kept: (SwapSent | null)[] = []; let signed = 0; Object.assign(sol.set, o.set);
  const run = swapGo({ conn: sol.conn, places: o.places ?? { from: sol.decimals(c.order.inputMint), to: sol.decimals(c.order.outputMint) }, send: async () => (typeof answer === "function" ? (answer as () => Promise<unknown>)() : answer), came: async () => null, signer: { signTransaction: async (tx) => { signed++; return o.hang ? new Promise<never>(() => undefined) : (sign(tx as unknown as VersionedTransaction, c.wallet) as never); } }, wallet: () => c.wallet, stage: () => undefined, keep: (s) => kept.push(s && { ...s }), wait: (ms) => (ms > 10_000 && !o.hang ? new Promise(() => undefined) : Promise.resolve()) }, { ...orderOf(c), ...o.order });
  return { run, sol, kept, count: () => signed };
}

describe("what became of a swap is Solana's to say", () => {
  it("a wrong last block from the service cannot end the wait early", async () => {
    const c = swapCase("sol-perc"), t = press(c, { status: "Failed", code: -1000 }, { order: { lastValid: 1 }, set: { height: [100], status: [null, null, null, { err: null }] } });
    await expect(t.run).resolves.toMatchObject({ signature: OWN }); expect(t.kept[0]!.lastValid).toBeGreaterThan(200);
  });
  it("a fully signed swap that the service says it did not take is followed all the same", async () => {
    for (const code of [-1, -2, -1003, -2003]) { const t = press(swapCase("sol-perc"), { status: "Failed", code }, { set: { status: [null, { err: null }] } }); await expect(t.run, String(code)).resolves.toMatchObject({ signature: OWN }); expect(t.sol.sent).toHaveLength(1); expect(t.count()).toBe(1); }
  });
  it("the visitor's own signature counts, not one the service names, and an amount out of bounds is not repeated", async () => {
    const t = press(swapCase("sol-perc"), { status: "Success", code: 0, signature: SIG, totalOutputAmount: "99999999999999999" }); await expect(t.run).resolves.toEqual({ signature: OWN, got: null });
  });
  it("a success that Solana never saw is not called done", async () => {
    const t = press(swapCase("sol-perc"), { status: "Success", code: 0, signature: SIG, totalOutputAmount: "58928890000" }, { set: { status: [null], height: [1, 2 ** 40] } });
    await expect(t.run).rejects.toMatchObject({ name: "PercUnsettled" }); expect(t.kept.at(-1)).not.toBeNull();
  });
  it("a market maker's swap: other SOL that comes in or goes out meanwhile is not mistaken for it", async () => {
    const c = swapCase("sol-usdc-maker"), kept = (sol: ReturnType<typeof pretendSolana>): SwapSent => ({ wallet: c.wallet, from: c.order.inputMint, to: c.order.outputMint, amount: c.order.inAmount, out: String(c.order["outAmount"]), least: String(c.order["otherAmountThreshold"]), signature: null, lastValid: 9, held: String(sol.units(c.order.inputMint, "before")), had: String(sol.units(c.order.outputMint, "before")), at: 1 });
    const run = (set: object) => { const sol = pretendSolana(c); Object.assign(sol.set, { height: [1, 100] }, set); return swapSettle({ conn: sol.conn, keep: () => undefined, wait: async () => undefined, came: async () => null }, kept(sol)); };
    // It went through while a little SOL arrived: before, this was told as "nothing was swapped".
    await expect(run({ balances: "gone", extra: 1_000_000 })).rejects.toThrow(/cannot tell.*Look at your wallet/);
    // SOL was sent elsewhere, and the swap never happened: before, this was told as "you received".
    await expect(run({ balances: "there", extra: -Number(c.order.inAmount) })).rejects.toThrow(/cannot tell/);
    await expect(run({ balances: "gone" })).resolves.toEqual({ signature: null, got: null }); await expect(run({ balances: "there" })).rejects.toThrow(/did not reach Solana in time/);
  });
});

describe("before the wallet is asked", () => {
  it("both coins' decimals are read from Solana: a wrong coin list cannot make one coin a thousand", async () => {
    const c = swapCase("usdc-perc"), t = press(c, {}, { places: { from: 9, to: 6 } }); await expect(t.run).rejects.toThrow(/decimals/); expect(t.count()).toBe(0);
    const u = press(c, {}, { places: { from: 6, to: 3 } }); await expect(u.run).rejects.toThrow(/decimals/); expect(u.count()).toBe(0);
  });
  it("a wallet that never answers does not lock the page", async () => { const t = press(swapCase("sol-perc"), {}, { hang: true }); await expect(t.run).rejects.toBeInstanceOf(SwapStop); await expect(t.run).rejects.toThrow(/did not answer.*Nothing was sent/); expect(t.kept).toEqual([]); });
  it("an automatic slippage without a bound is no offer", () => {
    const c = swapCase("sol-perc"), o = orderOf(c), out = 1_000_000n, at = (bps: number) => swapOrderRead({ ...c.order, outAmount: String(out), slippageBps: bps, otherAmountThreshold: String((out * BigInt(10_000 - bps)) / 10_000n) }, o.wish, 0);
    expect(at(9_900)).toBeNull(); expect(at(5_001)).toBeNull(); expect(at(1_500)).not.toBeNull();
  });
});

describe("words and numbers from outside", () => {
  const coin = (x: object = {}) => swapCoinRead({ id: OTHER, symbol: "ABC", name: "Abc", decimals: 6, usdPrice: 2, holderCount: 5000, liquidity: 1e6, audit: { mintAuthorityDisabled: true, freezeAuthorityDisabled: true }, ...x })!;
  it("a ticker that only looks like a known one is told", () => {
    for (const symbol of ["USDC\u3164", "USDC\u034F", "US\u200BDC", "USD\u0421", "\u0405OL", "S\u039FL", "S0L", "ＵＳＤＣ", "P\u0415RC", "$usdc", "USDC.", "BONK!"]) expect(swapWarnings(coin({ symbol })).map((w) => w.text).join(" "), JSON.stringify(symbol)).toMatch(/most people mean/);
    expect(swapWarnings(coin({ symbol: "SOLID" })).map((w) => w.text).join(" ")).not.toMatch(/most people mean/); expect(coin({ symbol: "\u3164\u115F" }).symbol).toBe(OTHER.slice(0, 4)); expect(coin({ symbol: "A" + "\u0301".repeat(12) }).symbol.length).toBeLessThan(5);
  });
  it("absurd numbers are not known instead of a line without an end", () => {
    const c = coin({ usdPrice: 1e300, liquidity: 1e200, holderCount: 1e99, mcap: 1e250, stats24h: { priceChange: 1e200, buyVolume: 1e99 } }); for (const t of [swapPrice(c.price), swapShort(c.liquidity), swapShort(c.holders, false), swapShort(c.value), swapShort(c.volume), swapMove(c.change)]) expect(t.length, t).toBeLessThan(16);
    expect(swapPrice(1e-30).length).toBeLessThan(24); expect(swapPrice(1e-30)).not.toMatch(/^\$0\.0+$/);
  });
  it("a balance of a coin with very many units still fits the field", () => { expect(swapUnits("12345678901234567", 0)).toBe(12_345_678_901_234_567n); expect(swapTyped("12345678901234567", 0)).toBe("12345678901234567"); });
  it("seeds keep their place", () => expect(SWAP_SEEDS.every((s) => !swapWarnings({ ...s, read: true, verified: true }).length)).toBe(true));
});

it("a service that never answers does not hold the next question", async () => {
  let n = 0; const api = swapApi({ now: Date.now, wait: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 5))), answer: 40, fetch: ((_: string, i: RequestInit) => (++n === 1 ? new Promise((_ok, no) => i.signal?.addEventListener("abort", () => no(new DOMException("x", "AbortError")))) : Promise.resolve(new Response("{\"a\":1}")))) as typeof fetch });
  await expect(api.order("/order?a=1")).rejects.toMatchObject({ name: "SwapBusy" }); await expect(api.order("/order?a=2")).resolves.toEqual({ a: 1 });
}, 3000);
