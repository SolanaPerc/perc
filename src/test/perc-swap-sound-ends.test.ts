// @vitest-environment node
import type { VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { swapGo, type SwapSent } from "@/lib/perc-swap-run";
import { orderOf, pretendSolana, swapCase, type Pretend } from "./perc-swap-kit";

/** How a real run ends, as the sound of the swap box reads it: what was thrown, and whether anything had been sent. */
async function endOf(name: string, set: Partial<Pretend["set"]>, answer: () => Promise<unknown> = async () => ({ status: "Failed", code: -1000 }), sign = true) {
  const c = swapCase(name), sol = pretendSolana(c); let sent = false; Object.assign(sol.set, { ...set, balances: undefined, extra: 0 });
  const run = swapGo({ conn: sol.conn, places: { from: sol.decimals(c.order.inputMint), to: sol.decimals(c.order.outputMint) }, send: async () => { Object.assign(sol.set, set); return answer(); }, signer: { signTransaction: async (t) => { if (!sign) throw new Error("User rejected the request."); const tx = t as unknown as VersionedTransaction; tx.signatures[tx.message.staticAccountKeys.findIndex((k) => k.toBase58() === c.wallet)] = new Uint8Array(64).fill(7); return t; } }, wallet: () => c.wallet, stage: () => undefined, keep: (s: SwapSent | null) => { sent ||= !!s; }, came: async () => null, wait: (ms) => (ms > 10_000 ? new Promise(() => undefined) : Promise.resolve()) }, orderOf(c));
  const e = await run.then(() => null, (x: unknown) => x as { name: string; tone: unknown }); return e && { name: e.name, tone: e.tone, sent };
}
describe("how a swap says that it failed", () => {
  it("refused in the practice run counts as failed, unless only the price moved", async () => {
    expect(await endOf("sol-perc", { err: { InstructionError: [3, { Custom: 77 }] } })).toEqual({ name: "SwapStop", tone: "failed", sent: false });
    expect(await endOf("sol-perc", { err: { InstructionError: [3, { Custom: 1 }] } })).toEqual({ name: "SwapStop", tone: "failed", sent: false });
    for (const err of [{ InstructionError: [3, { Custom: 6001 }] }, "BlockhashNotFound"]) expect(await endOf("sol-perc", { err })).toEqual({ name: "SwapStop", tone: null, sent: false });
    expect(await endOf("sol-perc", {}, undefined, false)).toEqual({ name: "SwapStop", tone: null, sent: false });
  });
  it("stopped on Solana or too late: sent, and known not to have gone through", async () => {
    expect(await endOf("sol-perc", { status: [{ err: { InstructionError: [3, { Custom: 6001 }] } }] })).toEqual({ name: "SwapStop", tone: null, sent: true });
    expect(await endOf("sol-perc", { status: [null], height: [1, 2 ** 40] })).toEqual({ name: "SwapStop", tone: null, sent: true });
  });
  it("one that nobody can tell is marked so", async () => {
    expect(await endOf("usdc-sol-maker", { height: [1, 2 ** 40], balances: "gone", extra: 0 }, async () => { throw new Error("fetch failed"); })).toBeNull();
    expect(await endOf("usdc-sol-maker", { height: [1, 2 ** 40], balances: "gone", extra: -2_000_000_000 }, async () => { throw new Error("fetch failed"); })).toMatchObject({ name: "SwapStop", tone: "unsure", sent: true });
  });
});
