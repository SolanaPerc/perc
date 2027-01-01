// @vitest-environment node
import { AddressLookupTableAccount, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { SwapStop, stopWords, swapGo, swapSentKept, swapSettle, type SwapCame, type SwapSent } from "@/lib/perc-swap-run";
import { swapBase58 } from "@/lib/perc-swap-check";
import { PercUnsettledError } from "@/lib/perp-confirm";
import { SWAP_MINTS, T22, mintBytes, mintWith, orderOf, pretendSolana, scaled, swapCase, tablesFor, type SwapCase } from "./perc-swap-kit";

const SIG = "5".repeat(87), OWN = swapBase58(new Uint8Array(64).fill(7)), put = (tx: VersionedTransaction, wallet: string) => { const i = tx.message.staticAccountKeys.findIndex((k) => k.toBase58() === wallet); tx.signatures[i] = new Uint8Array(64).fill(7); return tx; };
/** One press, with a wallet that signs and a service that answers `answer`. */
function press(c: SwapCase, answer: unknown | (() => Promise<unknown>), o: { sign?: (tx: VersionedTransaction) => VersionedTransaction | Promise<VersionedTransaction>; wallet?: () => string | null; came?: () => Promise<SwapCame>; set?: Partial<ReturnType<typeof pretendSolana>["set"]> } = {}) {
  const sol = pretendSolana(c), stages: string[] = [], kept: (SwapSent | null)[] = [], given: string[] = []; Object.assign(sol.set, o.set); let signed = 0;
  const run = swapGo({ conn: sol.conn, places: { from: sol.decimals(c.order.inputMint), to: sol.decimals(c.order.outputMint) }, send: async (tx) => { given.push(tx); return typeof answer === "function" ? (answer as () => Promise<unknown>)() : answer; }, came: o.came ?? (async () => null), signer: { signTransaction: async (tx) => { signed++; return (await (o.sign ?? ((t) => put(t, c.wallet)))(tx as unknown as VersionedTransaction)) as never; } }, wallet: o.wallet ?? (() => c.wallet), stage: (s) => stages.push(s), keep: (s) => kept.push(s && { ...s }), wait: (ms) => (ms > 10_000 ? new Promise(() => undefined) : Promise.resolve()) }, orderOf(c));
  return { run, sol, stages, kept, given, count: () => signed };
}
const success = { status: "Success", code: 0, signature: SIG, totalInputAmount: "1", totalOutputAmount: "123" };

describe("a swap from the press to Solana's answer", () => {
  for (const name of ["sol-perc", "usdc-perc", "sol-usdc-maker", "usdc-sol-maker", "sponsored", "usdt-jup"]) it(`${name}: checked, signed once, handed over once, done`, async () => {
    const c = swapCase(name), out = String(c.order["outAmount"]), t = press(c, { ...success, totalOutputAmount: out }, { came: async () => BigInt(out) });
    // The visitor's own signature names the transaction when the visitor pays the network; otherwise the service names it.
    await expect(t.run).resolves.toEqual({ signature: ["sol-perc", "usdc-perc", "usdt-jup"].includes(name) ? OWN : SIG, got: BigInt(out) });
    expect(t.stages).toEqual(["check", "wallet", "wait"]); expect(t.count()).toBe(1); expect(t.given).toHaveLength(1); expect(t.sol.sent).toHaveLength(0);
    // Written down before it goes out, and gone once it is settled.
    expect(t.kept[0]).toMatchObject({ wallet: swapCase(name).wallet }); expect(t.kept.at(-1)).toBeNull();
  });
  it("never reaches the wallet when a proof fails", async () => {
    const c = swapCase("usdc-perc");
    const wrong = press(c, success, { set: { after: (rows) => rows.map((r, i) => (c.accounts[i] === c.wallet && r ? [r[0] - 9_000_000, r[1], r[2], r[3]] : r)) } });
    await expect(wrong.run).rejects.toThrow(/more SOL/); expect(wrong.count()).toBe(0); expect(wrong.given).toHaveLength(0); expect(wrong.kept).toEqual([]);
    const moved = press(c, success, { set: { err: { InstructionError: [3, { Custom: 6001 }] } } });
    await expect(moved.run).rejects.toMatchObject({ name: "SwapStop", price: true, message: expect.stringMatching(/price moved/i) }); expect(moved.count()).toBe(0);
    const order = orderOf(c), other = pretendSolana(c);
    await expect(swapGo({ conn: other.conn, places: { from: 6, to: 6 }, send: async () => success, came: async () => null, signer: { signTransaction: async (tx) => tx }, wallet: () => c.wallet, stage: () => undefined, keep: () => undefined }, { ...order, least: order.out * 2n })).rejects.toThrow(/not the one you asked for/);
  });
  it("refuses quietly when the visitor does not approve, and when the wallet changes on the way", async () => {
    const c = swapCase("sol-perc"), no = press(c, success, { sign: () => { throw new Error("User rejected the request."); } });
    await expect(no.run).rejects.toThrow("Not approved in your wallet. Nothing was sent."); expect(no.given).toHaveLength(0); expect(no.kept).toEqual([]);
    let turn = 0; const other = press(c, success, { wallet: () => (++turn > 2 ? "somebody else" : c.wallet) });
    await expect(other.run).rejects.toThrow(/wallet changed/); expect(other.given).toHaveLength(0);
    const blank = press(c, success, { sign: (tx) => tx }); await expect(blank.run).rejects.toThrow(/did not sign/); expect(blank.given).toHaveLength(0);
  });
  it("says that nothing went out only when that is certain", async () => {
    const c = swapCase("sol-perc"), m = swapCase("usdc-sol-maker");
    for (const code of [-2, -1003, -2003]) { const t = press(m, { status: "Failed", code, error: "x" }); await expect(t.run).rejects.toMatchObject({ name: "SwapStop", message: expect.stringMatching(/Nothing was swapped/) }); expect(t.kept.at(-1)).toBeNull(); }
    // "Did not land" is asked of Solana: it did.
    const landed = press(c, { status: "Failed", code: -1000, signature: SIG }, { set: { status: [null, { err: null }] } }); await expect(landed.run).resolves.toMatchObject({ got: null });
    const late = press(c, { status: "Failed", code: -1000 }, { set: { status: [null], height: [1, 2 ** 40] } }); await expect(late.run).rejects.toThrow(/did not reach Solana in time/); expect(late.kept.at(-1)).toBeNull();
    const stopped = press(c, { status: "Failed", code: -1000, signature: SIG }, { set: { status: [{ err: { InstructionError: [3, { Custom: 6001 }] } }] } }); await expect(stopped.run).rejects.toThrow(/Solana stopped the swap/);
    // The service says done, Solana says stopped: Solana counts.
    const against = press(c, success, { set: { status: [{ err: { InstructionError: [1, { Custom: 9 }] } }] } }); await expect(against.run).rejects.toThrow(/Solana stopped/);
  });
  it("without an answer the same signed swap goes to Solana itself, and is not called failed while nobody can say", async () => {
    const c = swapCase("sol-perc"), t = press(c, async () => { throw new Error("fetch failed"); });
    await expect(t.run).resolves.toMatchObject({ got: null }); expect(t.sol.sent).toHaveLength(1); expect(Buffer.from(t.sol.sent[0]!).toString("base64")).toBe(t.given[0]); expect(t.count()).toBe(1);
    const dark = press(c, async () => { dark.sol.set.down = true; throw new Error("fetch failed"); }); await expect(dark.run).rejects.toBeInstanceOf(PercUnsettledError);
    expect(dark.kept.at(-1)).toMatchObject({ wallet: c.wallet, signature: expect.any(String) });
  });
  it("a market maker's swap without a signature is read from the wallet itself", async () => {
    const c = swapCase("usdc-sol-maker"), t = press(c, async () => { t.sol.set.balances = "gone"; throw new Error("fetch failed"); });
    await expect(t.run).resolves.toEqual({ signature: null, got: null }); expect(t.sol.sent).toHaveLength(0); // only the other side can complete it
    const no = press(c, async () => { no.sol.set.height = [1, 500]; throw new Error("fetch failed"); }); await expect(no.run).rejects.toThrow(/did not reach Solana in time/);
  });
});

describe("how much came, and when a swap may be called done", () => {
  const c = swapCase("sol-perc"), out = BigInt(String(c.order["outAmount"]));
  it("Solana's number counts before the service's; the service's is only told beside it, never as the exact one", async () => {
    await expect(press(c, { ...success, totalOutputAmount: String(out) }, { came: async () => out - 5n }).run).resolves.toEqual({ signature: OWN, got: out - 5n });
    await expect(press(c, { ...success, totalOutputAmount: String(out) }, { came: async () => { throw new Error("down"); } }).run).resolves.toEqual({ signature: OWN, got: null, told: out });
    // Nobody knows it: the swap went through, and only then the page says "about".
    await expect(press(c, success, { came: async () => null }).run).resolves.toEqual({ signature: OWN, got: null });
  });
  it("the service's success is not enough while Solana cannot be asked: the swap stays kept and is not called done", async () => {
    const came = vi.fn(async () => out), t = press(c, async () => { t.sol.set.down = true; return { ...success, totalOutputAmount: String(out) }; }, { came });
    await expect(t.run).rejects.toBeInstanceOf(PercUnsettledError); expect(t.kept.at(-1)).toMatchObject({ wallet: c.wallet, signature: OWN }); expect(came).not.toHaveBeenCalled();
  });
  it("a failed or late swap is never asked for its amount", async () => {
    const came = vi.fn(async () => out);
    await expect(press(c, success, { came, set: { status: [{ err: { InstructionError: [3, { Custom: 6001 }] } }] } }).run).rejects.toThrow(/Solana stopped the swap/);
    await expect(press(c, { status: "Failed", code: -1000 }, { came, set: { status: [null], height: [1, 2 ** 40] } }).run).rejects.toThrow(/did not reach Solana in time/); expect(came).not.toHaveBeenCalled();
  });
  it("a transaction the service names that brought nothing is not the swap: the wallet itself tells", async () => {
    const m = swapCase("usdc-sol-maker"), no = press(m, success, { came: async () => 0n, set: { height: [1, 500] } }); await expect(no.run).rejects.toMatchObject({ name: "PercUnsettled" }); expect(no.kept.at(-1)).not.toBeNull();
    const yes = press(m, async () => { yes.sol.set.balances = "gone"; return success; }, { came: async () => 0n }); await expect(yes.run).resolves.toMatchObject({ signature: null }); expect(yes.kept.at(-1)).toBeNull();
    const plain = press(m, async () => { plain.sol.set.balances = "gone"; return { status: "Success", code: 0 }; }); await expect(plain.run).resolves.toEqual({ signature: null, got: null });
  });
});

describe("a service that is in trouble or does not tell the truth", () => {
  const c = swapCase("sol-perc"), m = swapCase("usdc-sol-maker"), out = BigInt(String(m.order["outAmount"]));
  it("a fully signed swap goes to Solana also when the service answers with an error", async () => {
    for (const answer of [{ error: "Too many requests" }, { code: 500, message: "x" }, { status: "Failed", code: -1000 }, {}]) { const t = press(c, answer, { came: async () => 7n }); await expect(t.run).resolves.toEqual({ signature: OWN, got: 7n }); expect(t.sol.sent, JSON.stringify(answer)).toHaveLength(1); expect(Buffer.from(t.sol.sent[0]!).toString("base64")).toBe(t.given[0]); expect(t.count()).toBe(1); }
    // One that still lacks the other side's signature cannot be sent by anybody else.
    const maker = press(m, async () => { maker.sol.set.balances = "gone"; return { error: "Too many requests" }; }); await maker.run; expect(maker.sol.sent).toHaveLength(0);
  });
  it("a transaction that the service names counts only when the visitor's own signature stands in it", async () => {
    const came = vi.fn(async (): Promise<SwapCame> => "other"), strange = press(m, success, { came, set: { height: [1, 500] } });
    await expect(strange.run).rejects.toMatchObject({ name: "PercUnsettled" }); expect(strange.kept.at(-1)).not.toBeNull(); expect(came).toHaveBeenCalledWith(SIG, m.wallet, m.order.outputMint, OWN);
    const mine = press(m, success, { came: async () => out }); await expect(mine.run).resolves.toEqual({ signature: SIG, got: out });
    // Not said is not proven either: then only the wallet speaks, and no transaction is named.
    const dark = press(m, async () => { dark.sol.set.balances = "gone"; return { ...success, totalOutputAmount: String(out) }; }, { came: async () => null }); await expect(dark.run).resolves.toEqual({ signature: null, got: null });
  });
  it("nor does it make a swap failed: a stranger's failed transaction says nothing about this one", async () => {
    const err = { InstructionError: [3, { Custom: 6001 }] }, no = press(m, async () => { no.sol.set.balances = "gone"; return success; }, { came: async () => "other", set: { status: [{ err }] } }); await expect(no.run).resolves.toEqual({ signature: null, got: null });
    const yes = press(m, success, { came: async () => "failed", set: { status: [{ err }] } }); await expect(yes.run).rejects.toThrow(/Solana stopped the swap/); expect(yes.kept.at(-1)).toBeNull();
    // A name that Solana never saw does not end the swap either.
    const never = press(m, async () => { never.sol.set.balances = "gone"; return success; }, { set: { status: [null], height: [1, 500] } }); await expect(never.run).resolves.toEqual({ signature: null, got: null });
  });
});

describe("a coin that wallets count differently than Solana", () => {
  const ten = { data: mintBytes("ANTHROPIC"), owner: SWAP_MINTS.ANTHROPIC.owner }, none = (t: ReturnType<typeof press>) => { expect(t.count()).toBe(0); expect(t.given).toHaveLength(0); expect(t.kept).toEqual([]); };
  it("never reaches the wallet, whether it is paid or bought", async () => {
    const c = swapCase("sol-perc"), d = new Uint8Array(ten.data); d[44] = 6; const buy = press(c, success, { set: { mint: { [c.order.outputMint]: { ...ten, data: d } } } }); await expect(buy.run).rejects.toThrow(/different amount of one of these coins/); none(buy);
    const u = swapCase("usdc-perc"), pay = press(u, success, { set: { mint: { [u.order.inputMint]: { ...ten, data: d } } } }); await expect(pay.run).rejects.toThrow(/different amount/); none(pay);
    const grows = press(c, success, { set: { mint: { [c.order.outputMint]: { data: mintWith(10, new Uint8Array(52)), owner: T22 } } } }); await expect(grows.run).rejects.toThrow(/different amount/); none(grows);
  });
  it("one with a multiplier of exactly 1 is swapped as every other", async () => { const c = swapCase("sol-perc"), t = press(c, success, { came: async () => 5n, set: { mint: { [c.order.outputMint]: { data: scaled(1, 0, 1), owner: T22 } } } }); await expect(t.run).resolves.toEqual({ signature: OWN, got: 5n }); });
});

describe("a wallet that changes the swap", () => {
  const c = swapCase("sol-perc"), tables = [...tablesFor(c)].map(([k, d]) => new AddressLookupTableAccount({ key: new PublicKey(k), state: AddressLookupTableAccount.deserialize(d) }));
  const more = (extra: TransactionInstruction[]) => (tx: VersionedTransaction) => { const m = TransactionMessage.decompile(tx.message, { addressLookupTableAccounts: tables }); m.instructions.push(...extra); return put(new VersionedTransaction(m.compileToV0Message(tables)), c.wallet); };
  it("may add its own checks: then it is proved again and sent to Solana directly", async () => {
    const t = press(c, success, { sign: more([new TransactionInstruction({ programId: new PublicKey("L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95"), keys: [{ pubkey: new PublicKey(c.wallet), isSigner: true, isWritable: true }], data: Buffer.from([1]) })]) });
    await expect(t.run).resolves.toMatchObject({ got: null }); expect(t.given).toHaveLength(0); expect(t.sol.sent).toHaveLength(1); expect(t.sol.asked.filter((a) => a === "simulate")).toHaveLength(2);
  });
  it("and the exact amount is known then too: Solana tells it, also when it is a moment late", async () => {
    // The first real swap (31 Dec 2026): the wallet added three checks, so the service was never asked and nobody told the page what came.
    const check = () => new TransactionInstruction({ programId: new PublicKey("L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95"), keys: [{ pubkey: new PublicKey(c.wallet), isSigner: true, isWritable: true }], data: Buffer.from([1]) }), said = [null, null, 11_306_597_146n], came = vi.fn(async () => said.shift()!);
    const t = press(c, success, { sign: more([check(), check(), check()]), came }); await expect(t.run).resolves.toEqual({ signature: OWN, got: 11_306_597_146n }); expect(came).toHaveBeenCalledTimes(3); expect(came).toHaveBeenLastCalledWith(OWN, c.wallet, c.order.outputMint, OWN); expect(t.given).toHaveLength(0); expect(t.kept.at(-1)).toBeNull();
  });
  it("may add nothing else", async () => {
    const t = press(c, success, { sign: more([SystemProgram.transfer({ fromPubkey: new PublicKey(c.wallet), toPubkey: PublicKey.default, lamports: 5 })]) });
    await expect(t.run).rejects.toThrow(/Your wallet changed the swap/); expect(t.given).toHaveLength(0); expect(t.sol.sent).toHaveLength(0); expect(t.kept).toEqual([]);
  });
});

it("a kept swap is followed after a reload, only for its own wallet and only for a day", async () => {
  const s: SwapSent = { wallet: "W", from: "A", to: "B", amount: "10", out: "20", least: "19", signature: SIG, mine: SIG, lastValid: 9, held: "11", had: "0", at: 1000 }, text = JSON.stringify(s);
  expect(swapSentKept(text, "W", 2000)).toEqual(s); expect(swapSentKept(text, "X", 2000)).toBeNull(); expect(swapSentKept(text, "W", 1000 + 86_400_001)).toBeNull(); expect(swapSentKept("{", "W", 1)).toBeNull(); expect(swapSentKept(JSON.stringify({ ...s, amount: "-1" }), "W", 2000)).toBeNull();
  const sol = pretendSolana(swapCase("sol-perc")), kept: unknown[] = []; await expect(swapSettle({ conn: sol.conn, keep: (x) => kept.push(x), wait: async (ms) => (ms > 10_000 ? new Promise<void>(() => undefined) : undefined), came: async () => null }, s)).resolves.toEqual({ signature: SIG, got: null }); expect(kept).toEqual([null]);
});
it("words for a refused practice run", () => {
  expect(stopWords({ InstructionError: [4, { Custom: 6001 }] }, [])).toMatch(/price moved/i); expect(stopWords({ InstructionError: [2, { Custom: 1 }] }, ["Transfer: insufficient lamports 5, need 9"])).toMatch(/does not hold enough/); expect(stopWords("BlockhashNotFound", null)).toMatch(/too old/); expect(stopWords({ InstructionError: [2, { Custom: 6024 }] }, [])).toMatch(/practice run/);
  expect(new SwapStop("x").price).toBe(false);
});
