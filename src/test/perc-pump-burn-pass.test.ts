// @vitest-environment node
/**
 * The fee runner's one pass, run offline against a stand-in for Solana and for the swap service. No network, no
 * real key: the signer is a throwaway. Each test states what the stand-in chain holds and what it answers, and checks
 * what the runner saved, sent and wrote down.
 */
import { Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { percPumpPass, percPumpVaults, type PumpDeps, type PumpMove } from "@/lib/perc-pump-burn.server";
import { PERC_PUMP_MAX_FEE, PERC_PUMP_MIN_UNITS, PERC_PUMP_RESERVE, PERC_PUMP_SLIPPAGE_BPS, PERC_PUMP_SOL } from "@/lib/perc-pump-burn";
import { PERC_BURN_COIN } from "@/lib/perp-fees";
import { percHolder } from "@/lib/perp-launch-tx";

const SYSTEM = "11111111111111111111111111111111", TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const BLOCKHASH = "GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi", VALID_UNTIL = 1_000;
type Acct = { data: [string, string]; lamports: number; owner: string } | null;
const wallet = (lamports: bigint): Acct => ({ data: ["", "base64"], lamports: Number(lamports), owner: SYSTEM });
/** A token account holding `units`, owned by `owner`, with no delegate and no close authority. */
const holder = (owner: PublicKey, units: bigint, o: { delegate?: boolean } = {}): Acct => {
  const b = Buffer.alloc(165); new PublicKey(PERC_BURN_COIN).toBuffer().copy(b, 0); owner.toBuffer().copy(b, 32); b.writeBigUInt64LE(units, 64);
  if (o.delegate) b.writeUInt32LE(1, 72);
  return { data: [b.toString("base64"), "base64"], lamports: 2_039_280, owner: TOKEN };
};

type World = {
  /** What the chain holds before: the wallet's SOL, its PERC, fees waiting in the curve vault. */
  lamports: bigint; perc: bigint; curve?: bigint;
  /** What the rehearsal answers: the wallet and its PERC account afterwards, or an error. */
  after?: { lamports: bigint; perc: bigint; percOwner?: PublicKey; delegate?: boolean; walletOwner?: string }; simError?: unknown;
  fee?: number | null; enabled?: boolean[]; saves?: boolean; send?: () => string; status?: ({ err: unknown; confirmationStatus?: string } | null); blockHeight?: number;
  ask?: (url: string) => unknown;
  /** PERC the wallet really holds when read back after a confirmed purchase. */
  arrived?: bigint;
};
function run(w: World) {
  const signer = Keypair.generate(), me = signer.publicKey, calls: string[] = [], saved: PumpMove[] = [], settled: [string, string, bigint | null][] = [];
  const enabled = [...(w.enabled ?? [])];
  let landed = false;
  const deps: PumpDeps = {
    signer, real: true,
    enabled: async () => { calls.push("enabled"); return enabled.length ? enabled.shift()! : true; },
    save: async (m) => { calls.push("save"); saved.push(m); return w.saves ?? true; },
    settle: async (signature, status, unitsOut) => { calls.push(`settle:${status}`); settled.push([signature, status, unitsOut]); },
    ask: async (url) => { calls.push("ask"); return w.ask ? w.ask(url) : null; },
    rpc: (async (method: string, params: unknown[]) => {
      calls.push(method);
      if (method === "getMultipleAccounts") {
        const asked = (params[0] as string[]).length, held = landed && w.arrived !== undefined ? w.arrived : w.perc, mine = [wallet(w.lamports), held > 0n ? holder(me, held) : null];
        return { value: asked === 2 ? mine : [...mine, w.curve ? wallet(w.curve + 890_880n) : null, null] };
      }
      if (method === "getMinimumBalanceForRentExemption") return 890_880;
      if (method === "getLatestBlockhash") return { value: { blockhash: BLOCKHASH, lastValidBlockHeight: VALID_UNTIL } };
      if (method === "getFeeForMessage") return { value: w.fee === undefined ? 5_000 : w.fee };
      if (method === "simulateTransaction") {
        if (w.simError || !w.after) return { value: { err: w.simError ?? "no rehearsal answer", accounts: null } };
        const a = w.after, own = a.percOwner ?? me;
        return { value: { err: null, accounts: [{ ...wallet(a.lamports)!, owner: a.walletOwner ?? SYSTEM }, a.perc > 0n || a.delegate ? holder(own, a.perc, { delegate: !!a.delegate }) : a.percOwner ? holder(own, 0n) : { data: ["", "base64"], lamports: 0, owner: SYSTEM }, null] } };
      }
      if (method === "sendTransaction") { const out = w.send ? w.send() : "sent"; landed = true; return out; }
      if (method === "getSignatureStatuses") return { value: [w.status === undefined ? { err: null, confirmationStatus: "confirmed" } : w.status] };
      if (method === "getBlockHeight") return w.blockHeight ?? 0;
      throw new Error(`unexpected call ${method}`);
    }) as PumpDeps["rpc"],
  };
  return { deps, me, calls, saved, settled, pass: () => percPumpPass(deps) };
}
const sent = (calls: string[]) => calls.includes("sendTransaction");
const BURN = { lamports: PERC_PUMP_RESERVE, perc: 7_000_000n, after: { lamports: PERC_PUMP_RESERVE - 5_000n, perc: 0n } };

describe("fee runner: when it does nothing", () => {
  it("switched off: reads the wallet, sends nothing, saves nothing", async () => {
    const t = run({ ...BURN, enabled: [false] }), r = await t.pass();
    expect(r).toEqual({ done: null, idle: false, stopped: "The pump.fun fee burn is switched off." });
    expect(sent(t.calls)).toBe(false); expect(t.saved).toEqual([]);
  });
  it("too little SOL for network fees: stops", async () => {
    const t = run({ lamports: 1_000_000n, perc: 5n }), r = await t.pass();
    expect(r.stopped).toMatch(/enough SOL/); expect(sent(t.calls)).toBe(false);
  });
  it("nothing held and nothing waiting: idle, with no transaction built", async () => {
    const t = run({ lamports: PERC_PUMP_RESERVE, perc: 0n }), r = await t.pass();
    expect(r).toEqual({ done: null, idle: true, stopped: null });
    expect(t.calls).not.toContain("getLatestBlockhash");
  });
  it("fees under the smallest collection are left waiting", async () => {
    const t = run({ lamports: PERC_PUMP_RESERVE, perc: 0n, curve: PERC_PUMP_MIN_UNITS - 1n });
    expect((await t.pass()).idle).toBe(true);
  });
});

describe("fee runner: a burn that goes through", () => {
  it("is saved before it is sent, then written down as confirmed", async () => {
    const t = run(BURN), r = await t.pass();
    expect(r.stopped).toBeNull(); expect(r.done).toMatchObject({ kind: "burn", unitsIn: 7_000_000n, unitsOut: null, lastValidBlockHeight: VALID_UNTIL });
    expect(t.calls.indexOf("save")).toBeGreaterThan(-1);
    expect(t.calls.indexOf("save")).toBeLessThan(t.calls.indexOf("sendTransaction"));
    expect(t.calls.indexOf("simulateTransaction")).toBeLessThan(t.calls.indexOf("save"));
    expect(t.settled).toEqual([[r.done!.signature, "confirmed", null]]);
    expect(t.saved[0]!.signature).toBe(r.done!.signature);
  });
  it("asks the switch again after the rehearsal, and sends nothing if it was turned off meanwhile", async () => {
    const t = run({ ...BURN, enabled: [true, false] }), r = await t.pass();
    expect(r.stopped).toBe("The pump.fun fee burn is switched off.");
    expect(t.calls).toContain("simulateTransaction"); expect(sent(t.calls)).toBe(false); expect(t.saved).toEqual([]);
  });
});

describe("fee runner: refusals before anything is sent", () => {
  const refused = async (w: World, why: RegExp) => { const t = run(w), r = await t.pass(); expect(r.stopped).toMatch(why); expect(r.done).toBeNull(); expect(sent(t.calls)).toBe(false); expect(t.saved).toEqual([]); expect(t.settled).toEqual([]); };
  it("a network fee above the limit", () => refused({ ...BURN, fee: Number(PERC_PUMP_MAX_FEE) + 1 }, /network fee is above/));
  it("a network fee that could not be read", () => refused({ ...BURN, fee: null }, /network fee is above/));
  it("a rehearsal that fails", () => refused({ ...BURN, simError: { InstructionError: [0, "Custom"] } }, /did not pass its rehearsal/));
  it("a burn that would leave PERC behind", () => refused({ ...BURN, after: { lamports: BURN.after.lamports, perc: 1n } }, /would not remove exactly the PERC held/));
  it("a burn that would cost more SOL than network fees", () => refused({ ...BURN, after: { lamports: PERC_PUMP_RESERVE - PERC_PUMP_MAX_FEE - 1n, perc: 0n } }, /more SOL than network fees/));
  it("a transaction that would hand the PERC account to another key", () => refused({ ...BURN, after: { ...BURN.after, percOwner: Keypair.generate().publicKey } }, /who controls the fee wallet/));
  it("a transaction that would leave a delegate on the PERC account", () => refused({ ...BURN, after: { ...BURN.after, delegate: true } }, /who controls the fee wallet/));
  it("a transaction that would turn the wallet into a program-owned account", () => refused({ ...BURN, after: { ...BURN.after, walletOwner: TOKEN } }, /who controls the fee wallet/));
  it("a transaction that cannot be saved is not sent", async () => {
    const t = run({ ...BURN, saves: false }), r = await t.pass();
    expect(r.stopped).toBe("The transaction could not be saved, so it was not sent."); expect(sent(t.calls)).toBe(false); expect(t.settled).toEqual([]);
  });
});

describe("fee runner: failures after the transaction is saved", () => {
  it("a refusal by the node is written down as failed", async () => {
    const t = run({ ...BURN, send: () => { throw new Error("Transaction simulation failed: custom program error: 0x1"); } }), r = await t.pass();
    expect(r.stopped).toMatch(/refused the transaction before it was sent on/);
    expect(t.settled.map((s) => s[1])).toEqual(["failed"]);
  });
  it("a connection that drops while sending is left unsettled, never called failed", async () => {
    const t = run({ ...BURN, send: () => { throw new Error("fetch failed"); } }), r = await t.pass();
    expect(r.stopped).toBe("A fee-wallet transaction was sent and is not confirmed yet.");
    expect(t.saved).toHaveLength(1); expect(t.settled).toEqual([]);
  });
  it("a transaction Solana rejected is written down as failed", async () => {
    const t = run({ ...BURN, status: { err: { InstructionError: [0, { Custom: 1 }] } } }), r = await t.pass();
    expect(r.stopped).toBe("The burn did not land (failed). Nothing moved."); expect(t.settled.map((s) => s[1])).toEqual(["failed"]);
  });
  it("a transaction that never landed before its window closed is written down as expired", async () => {
    const t = run({ ...BURN, status: null, blockHeight: VALID_UNTIL + 1 }), r = await t.pass();
    expect(r.stopped).toBe("The burn did not land (expired). Nothing moved."); expect(t.settled.map((s) => s[1])).toEqual(["expired"]);
  });
  it("a status that cannot be read leaves it unsettled", async () => {
    const t = run(BURN); const rpc = t.deps.rpc;
    t.deps.rpc = (async (method: string, params: unknown[]) => { if (method === "getSignatureStatuses") throw new Error("rpc down"); return rpc(method, params); }) as PumpDeps["rpc"];
    const r = await t.pass();
    expect(r.stopped).toBe("A fee-wallet transaction was sent and is not confirmed yet."); expect(t.settled).toEqual([]);
  });
});

describe("fee runner: collecting and buying", () => {
  const waiting = PERC_PUMP_MIN_UNITS + 10_000_000n;
  it("collects waiting fees when the rehearsal shows them arriving", async () => {
    const t = run({ lamports: PERC_PUMP_RESERVE, perc: 0n, curve: waiting, after: { lamports: PERC_PUMP_RESERVE + waiting - 5_000n, perc: 0n } }), r = await t.pass();
    expect(r.done).toMatchObject({ kind: "claim", unitsIn: waiting, unitsOut: waiting - 5_000n });
    expect(t.settled.map((s) => s[1])).toEqual(["confirmed"]);
  });
  it("refuses a collection that would bring less than the waiting fees", async () => {
    const t = run({ lamports: PERC_PUMP_RESERVE, perc: 0n, curve: waiting, after: { lamports: PERC_PUMP_RESERVE + waiting / 2n, perc: 0n } }), r = await t.pass();
    expect(r.stopped).toMatch(/would not bring the waiting fees/); expect(sent(t.calls)).toBe(false);
  });
  it("the collection goes only to the wallet's own vaults", () => {
    const me = Keypair.generate().publicKey, v = percPumpVaults(me);
    expect(v.wrapped.equals(percHolder(new PublicKey(PERC_PUMP_SOL), me))).toBe(true);
    expect(v.pool.equals(percHolder(new PublicKey(PERC_PUMP_SOL), v.authority))).toBe(true);
  });
  const spare = PERC_PUMP_MIN_UNITS, rich = { lamports: PERC_PUMP_RESERVE + spare, perc: 0n };
  const quote = { inputMint: PERC_PUMP_SOL, outputMint: PERC_BURN_COIN, swapMode: "ExactIn", slippageBps: PERC_PUMP_SLIPPAGE_BPS, inAmount: spare.toString(), outAmount: "1000000", otherAmountThreshold: "990000", priceImpactPct: "0.01" };
  it("buys nothing without a usable price", async () => {
    const t = run({ ...rich, ask: () => null }), r = await t.pass();
    expect(r.stopped).toBe("The swap service gave no usable price for PERC. Nothing was sent."); expect(sent(t.calls)).toBe(false);
  });
  it("buys nothing on a quote that moves the price too far", async () => {
    const t = run({ ...rich, ask: (url) => (url.includes("/quote") ? { ...quote, priceImpactPct: "0.5" } : null) });
    expect((await t.pass()).stopped).toMatch(/no usable price/);
  });
  it("refuses a purchase the swap service did not build, or built unreadably", async () => {
    const none = run({ ...rich, ask: (url) => (url.includes("/quote") ? quote : null) });
    expect((await none.pass()).stopped).toBe("The swap service did not build the purchase. Nothing was sent.");
    const junk = run({ ...rich, ask: (url) => (url.includes("/quote") ? quote : { swapTransaction: "AAAA" }) });
    expect((await junk.pass()).stopped).toBe("The swap service returned an unreadable purchase. Nothing was sent.");
    expect(sent(none.calls) || sent(junk.calls)).toBe(false);
  });
  it("refuses a purchase that names another payer", async () => {
    const other = Keypair.generate().publicKey;
    const foreign = new VersionedTransaction(new TransactionMessage({ payerKey: other, recentBlockhash: BLOCKHASH, instructions: [SystemProgram.transfer({ fromPubkey: other, toPubkey: other, lamports: 1 })] }).compileToV0Message());
    const t = run({ ...rich, ask: (url) => (url.includes("/quote") ? quote : { swapTransaction: Buffer.from(foreign.serialize()).toString("base64") }) }), r = await t.pass();
    expect(r.stopped).toBe("The swap service returned a purchase the fee wallet should not sign. Nothing was sent."); expect(sent(t.calls)).toBe(false); expect(t.saved).toEqual([]);
  });
  it("a purchase that spends the quoted SOL and brings the quoted PERC goes through, recorded with what arrived", async () => {
    // The rehearsal showed 995,000 arriving; 996,000 really did. The record carries what the chain shows afterwards.
    const t = run({ ...rich, after: { lamports: PERC_PUMP_RESERVE - 5_000n - 2_039_280n, perc: 995_000n }, arrived: 996_000n });
    const mine = new VersionedTransaction(new TransactionMessage({ payerKey: t.me, recentBlockhash: BLOCKHASH, instructions: [SystemProgram.transfer({ fromPubkey: t.me, toPubkey: t.me, lamports: 1 })] }).compileToV0Message());
    t.deps.ask = async (url) => (url.includes("/quote") ? quote : { swapTransaction: Buffer.from(mine.serialize()).toString("base64") });
    const r = await t.pass();
    expect(r.stopped).toBeNull(); expect(r.done).toMatchObject({ kind: "buy", unitsIn: spare, unitsOut: 996_000n });
    expect(t.settled).toEqual([[r.done!.signature, "confirmed", 996_000n]]);
  });
  it("refuses a purchase that would bring less PERC than quoted", async () => {
    const t = run({ ...rich, after: { lamports: PERC_PUMP_RESERVE - 5_000n - 2_039_280n, perc: 900_000n } });
    const mine = new VersionedTransaction(new TransactionMessage({ payerKey: t.me, recentBlockhash: BLOCKHASH, instructions: [SystemProgram.transfer({ fromPubkey: t.me, toPubkey: t.me, lamports: 1 })] }).compileToV0Message());
    t.deps.ask = async (url) => (url.includes("/quote") ? quote : { swapTransaction: Buffer.from(mine.serialize()).toString("base64") });
    const r = await t.pass();
    expect(r.stopped).toBe("The purchase would bring less PERC than quoted. Nothing was sent."); expect(sent(t.calls)).toBe(false);
  });
});
