import { readFileSync } from "node:fs";
import { AddressLookupTableAccount, MessageV0, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction, type AccountKeysFromLookups, type TransactionInstruction } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { SWAP_MAKERS, SWAP_ROUTER, swapCalls, swapFields, swapMovesRead, swapPlaces, swapSameAsk, swapWordsProblem, type SwapAccount, type SwapAsk, type SwapRead } from "@/lib/perc-swap-check";

/*
 * Nine real answers of the swap service with Solana's own practice run of each, taken 30 December 2026 and never signed. The asking
 * wallets are replaced by one that nobody has. They cover both routes, SOL on either side, three coins on the way, and a sponsor.
 */
type Row = [number, string, string, number] | null;
type Case = { name: string; wallet: string; order: Record<string, string | number>; look: { writable: string[]; readonly: string[] }; fee: number; accounts: string[]; before: Row[]; after: Row[] };
const CASES = JSON.parse(readFileSync("src/test/fixtures/perc-swap-orders.json", "utf8")) as Case[];
const bytes = (s: string) => new Uint8Array(Buffer.from(s, "base64")), account = (r: Row): SwapAccount => r && { lamports: BigInt(r[0]), owner: r[1], data: r[2] ? bytes(r[2]) : new Uint8Array(r[3]) };
/** The message with its lookup tables already answered. */
function open(c: Case): SwapRead {
  const m = VersionedTransaction.deserialize(bytes(String(c.order["transaction"]))).message as MessageV0, look: AccountKeysFromLookups = { writable: c.look.writable.map((k) => new PublicKey(k)), readonly: c.look.readonly.map((k) => new PublicKey(k)) };
  const keys = m.getAccountKeys.bind(m); m.getAccountKeys = (() => keys({ accountKeysFromLookups: look })) as typeof m.getAccountKeys;
  return swapCalls(m, [] as AddressLookupTableAccount[]);
}
/** What was asked for: the order's coins and amount, the least it promised, and the network costs that it puts on the wallet. */
const ask = (c: Case): SwapAsk => {
  const o = c.order, mine = (who: string, what: string) => (o[who] === c.wallet ? BigInt(o[what] ?? 0) : 0n);
  const network = mine("signatureFeePayer", "signatureFeeLamports") + mine("prioritizationFeePayer", "prioritizationFeeLamports") + mine("rentFeePayer", "rentFeeLamports");
  return { wallet: c.wallet, from: String(o["inputMint"]), to: String(o["outputMint"]), amount: BigInt(o["inAmount"]!), least: BigInt(o["otherAmountThreshold"]!), network };
};
const places = (c: Case) => swapPlaces(PublicKey, c.wallet), one = (name: string) => CASES.find((c) => c.name === name)!;
const moves = (c: Case, a = ask(c), change?: (before: SwapAccount[], after: SwapAccount[]) => void) => { const b = c.before.map(account), d = c.after.map(account); change?.(b, d); return swapMovesRead(c.accounts, b, d, a, { payer: open(c).payer, fee: BigInt(c.fee) }); };
const mineAt = (c: Case, mint: string) => c.accounts.findIndex((k) => places(c)(mint).includes(k));
const put = (d: Uint8Array, at: number, v: bigint) => { const x = d.slice(); new DataView(x.buffer).setBigUint64(at, v, true); return x; };

describe("real swaps pass both proofs", () => {
  it("covers both routes, a sponsor and every shape seen", () => {
    expect(CASES.map((c) => c.name)).toEqual(expect.arrayContaining(["sol-perc", "usdc-perc", "sol-usdc-maker", "usdc-sol-maker", "bonk-usdc", "usdc-sol", "sponsored", "sponsored-2", "usdt-jup"]));
    const kinds = new Set(CASES.flatMap((c) => open(c).calls.map((x) => swapFields(x)?.kind).filter(Boolean)));
    expect([...kinds].sort()).toEqual(["maker", "route", "shared"]);
  });
  for (const c of CASES) it(`${c.name}: the words and the practice run`, () => {
    const r = open(c), a = ask(c);
    expect(swapWordsProblem(r, a, places(c))).toBeNull();
    const m = moves(c);
    expect(m.problem).toBeNull(); expect(m.paid).toBe(a.amount); expect(m.gained).toBeGreaterThanOrEqual(a.least); expect(m.network).toBeLessThan(20_000_000n);
  });
});

describe("the words: anything else is refused", () => {
  const c = one("usdc-perc"), r = open(c), a = ask(c), no = (x: SwapRead, b: SwapAsk = a, extras = false) => swapWordsProblem(x, b, places(c), extras);
  const other = "CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH", with_ = (call: SwapRead["calls"][number]): SwapRead => ({ ...r, calls: [...r.calls, call] });
  const me = { key: c.wallet, signer: true, writable: true }, to = { key: other, signer: false, writable: true };
  it("another wallet, coin, amount or a smaller least", () => {
    expect(no(r, { ...a, wallet: other })).toMatch(/another wallet/);
    for (const b of [{ ...a, from: a.to }, { ...a, to: other }, { ...a, amount: a.amount - 1n }, { ...a, amount: a.amount + 1n }, { ...a, least: a.least * 2n }]) expect(no(r, b)).toMatch(/not the one you asked for/);
  });
  it("coins sent on, a right given away, an account closed to somebody, an unknown program, a second swap", () => {
    const token = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", usdc = places(c)(a.from)[0]!;
    for (const data of [[3, 1, 0, 0, 0, 0, 0, 0, 0], [12, 1, 0, 0, 0, 0, 0, 0, 0, 6], [4, 1, 0, 0, 0, 0, 0, 0, 0], [6, 2, 1]]) expect(no(with_({ program: token, data: Uint8Array.from(data), accounts: [{ key: usdc, signer: false, writable: true }, to, me] }))).toMatch(/does not know/);
    expect(no(with_({ program: token, data: Uint8Array.of(9), accounts: [{ key: usdc, signer: false, writable: true }, to, me] }))).toMatch(/somewhere else/);
    expect(no(with_({ program: token, data: Uint8Array.of(9), accounts: [{ key: places(c)("So11111111111111111111111111111111111111112")[0]!, signer: false, writable: true }, to, me] }))).toMatch(/somewhere else/);
    expect(no(with_({ program: other, data: new Uint8Array(), accounts: [me] }))).toMatch(/does not know/);
    expect(no(with_(r.calls.find((x) => x.program === SWAP_ROUTER)!))).toMatch(/not the one/);
    expect(no({ ...r, calls: r.calls.filter((x) => x.program !== SWAP_ROUTER) })).toMatch(/not the one/);
  });
  it("SOL sent away, a new owner for the wallet, a fee without a bound", () => {
    const sys = (ix: TransactionInstruction) => ({ program: ix.programId.toBase58(), data: new Uint8Array(ix.data), accounts: ix.keys.map((k) => ({ key: k.pubkey.toBase58(), signer: k.isSigner, writable: k.isWritable })) });
    const from = new PublicKey(c.wallet), toPubkey = new PublicKey(other);
    expect(no(with_(sys(SystemProgram.transfer({ fromPubkey: from, toPubkey, lamports: 5_000_001 }))))).toMatch(/high network fee/);
    expect(no(with_(sys(SystemProgram.transfer({ fromPubkey: from, toPubkey, lamports: 1_000 }))))).toBeNull(); // a tip: small, and counted by the practice run
    expect(no(with_(sys(SystemProgram.assign({ accountPubkey: from, programId: toPubkey }))))).toMatch(/does not know/);
    const price = new Uint8Array(9); price[0] = 3; new DataView(price.buffer).setBigUint64(1, 50_000_000_000n, true);
    expect(no({ ...r, calls: [...r.calls.filter((x) => x.data[0] !== 3), { program: "ComputeBudget111111111111111111111111111111", data: price, accounts: [] }] })).toMatch(/high network fee/);
  });
  it("another place for what arrives, in every kind of swap", () => {
    for (const name of ["usdc-perc", "bonk-usdc", "usdt-jup", "sol-usdc-maker"]) {
      const q = one(name), x = open(q), at = x.calls.findIndex((k) => k.program === SWAP_ROUTER || k.program === SWAP_MAKERS), gets = swapFields(x.calls[at]!)!.gets;
      const calls = x.calls.map((k, i) => (i === at ? { ...k, accounts: k.accounts.map((y) => (y.key === gets ? { ...y, key: other } : y)) } : k));
      expect(swapWordsProblem({ ...x, calls }, ask(q), places(q)), name).toMatch(/somewhere else/);
    }
  });
  it("takes the checks a wallet adds only once the wallet has signed", () => {
    const more = with_({ program: "L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95", data: Uint8Array.of(1), accounts: [me] });
    expect(no(more)).toMatch(/does not know/); expect(no(more, a, true)).toBeNull();
    expect(swapSameAsk(r, more)).toBe(true); expect(swapSameAsk(r, r)).toBe(true);
    expect(swapSameAsk(r, with_({ program: other, data: new Uint8Array(), accounts: [] }))).toBe(false); expect(swapSameAsk(r, { ...r, blockhash: "x" })).toBe(false); expect(swapSameAsk(r, { ...r, payer: other })).toBe(false);
  });
});

describe("the practice run: every account that can change is looked at", () => {
  const c = one("usdc-perc"), a = ask(c), wallet = c.accounts.indexOf(c.wallet), usdc = mineAt(c, a.from), perc = mineAt(c, a.to), more = (x: SwapAccount, by: bigint) => ({ ...x!, lamports: x!.lamports + by }), data = (x: SwapAccount, d: Uint8Array) => ({ ...x!, data: d });
  const units = (x: SwapAccount) => new DataView(x!.data.buffer, x!.data.byteOffset).getBigUint64(64, true);
  it("more taken, less given, more SOL gone", () => {
    expect(moves(c, a, (_, y) => { y[usdc] = data(y[usdc]!, put(y[usdc]!.data, 64, units(y[usdc]!) - 1n)); }).problem).toMatch(/more than you entered/);
    expect(moves(c, a, (_, y) => { y[perc] = data(y[perc]!, put(y[perc]!.data, 64, a.least - 1n)); }).problem).toMatch(/Less would arrive/);
    expect(moves(c, a, (_, y) => { y[wallet] = more(y[wallet]!, -2_000_000n); }).problem).toMatch(/more SOL/);
  });
  it("a right over an account, a lost account, a wallet that is no longer a plain wallet", () => {
    const delegate = (d: Uint8Array) => { const x = put(d, 121, 5n); x[72] = 1; x.fill(7, 76, 108); return x; }, close = (d: Uint8Array) => { const x = d.slice(); x[129] = 1; x.fill(7, 133, 165); return x; };
    for (const at of [usdc, perc]) for (const f of [delegate, close]) expect(moves(c, a, (_, y) => { y[at] = data(y[at]!, f(y[at]!.data)); }).problem).toMatch(/right over your coins/);
    expect(moves(c, a, (_, y) => { const d = y[usdc]!.data.slice(); d.fill(9, 32, 64); y[usdc] = data(y[usdc]!, d); }).problem).toMatch(/give one of your accounts away/);
    expect(moves(c, a, (_, y) => { y[wallet] = { ...y[wallet]!, owner: "Stake11111111111111111111111111111111111111" }; }).problem).toMatch(/change your wallet/);
  });
  it("another coin of the visitor that shrinks, and a run that does not cover everything", () => {
    const x = one("bonk-usdc"), b = ask(x), j = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", i = x.accounts.findIndex((k, n) => k !== x.wallet && !places(x)(b.from).includes(k) && !places(x)(b.to).includes(k) && x.before[n] && x.after[n]);
    const mine = (n: bigint) => { const d = put(account(x.before[mineAt(x, b.from)]!)!.data, 64, n); d.set(new PublicKey(j).toBytes(), 0); return { lamports: 2_039_280n, owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", data: d }; };
    expect(moves(x, b, (p, y) => { p[i] = mine(10n); y[i] = mine(9n); }).problem).toMatch(/another coin/); expect(moves(x, b, (p, y) => { p[i] = mine(10n); y[i] = mine(11n); }).problem).toBeNull();
    expect(moves(x, b, (_, y) => { y.pop(); }).problem).toMatch(/could not be read in full/);
  });
  it("SOL on either side is counted exactly", () => {
    const buy = one("sol-perc"), sell = one("usdc-sol-maker"), at = (x: Case) => x.accounts.indexOf(x.wallet);
    expect(moves(buy, ask(buy), (_, y) => { y[at(buy)] = more(y[at(buy)]!, -900_000n); }).problem).toMatch(/more SOL/);
    expect(moves(sell, ask(sell), (_, y) => { y[at(sell)] = more(y[at(sell)]!, -1n); }).problem).toMatch(/Less would arrive/);
  });
});

describe("every recorded swap, changed in one way", () => {
  const other = "CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH", token = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
  for (const c of CASES) it(`${c.name}: one unit off, one step more, one coin less`, () => {
    const r = open(c), a = ask(c), words = (x: SwapRead, b = a) => swapWordsProblem(x, b, places(c));
    for (const b of [{ ...a, amount: a.amount - 1n }, { ...a, amount: a.amount + 1n }, { ...a, wallet: other }, { ...a, from: other }, { ...a, to: other }]) expect(words(r, b)).not.toBeNull();
    // A transfer, an approval, a new owner and a closing of the paid coin's account, each put behind the real swap.
    const me = { key: c.wallet, signer: true, writable: true }, to = { key: other, signer: false, writable: true }, paid = { key: places(c)(a.from)[0]!, signer: false, writable: true };
    for (const data of [[3, 1, 0, 0, 0, 0, 0, 0, 0], [4, 1, 0, 0, 0, 0, 0, 0, 0], [6, 2, 1], [9]]) expect(words({ ...r, calls: [...r.calls, { program: token, data: Uint8Array.from(data), accounts: [paid, to, me] }] })).not.toBeNull();
    expect(words({ ...r, calls: r.calls.flatMap((x) => (swapFields(x) ? [x, x] : [x])) })).not.toBeNull();
    // The practice run: one unit more than arrived is asked for, a missing account, an account handed over.
    const got = moves(c), mine = c.accounts.map((_, i) => i).filter((i) => { const x = account(c.after[i]!); return x !== null && x.data.length >= 165 && new PublicKey(x.data.slice(32, 64)).toBase58() === c.wallet; });
    expect(moves(c, { ...a, least: got.gained + 1n }).problem).toMatch(/Less would arrive/);
    expect(moves(c, a, (_, y) => { y.pop(); }).problem).toMatch(/could not be read in full/);
    for (const i of mine) if (account(c.before[i]!)?.data.length) expect(moves(c, a, (_, y) => { const d = y[i]!.data.slice(); d.fill(9, 32, 64); y[i] = { ...y[i]!, data: d }; }).problem).toMatch(/give one of your accounts away/);
  });
});

it("a message is read with the addresses of its lookup tables, and not without them", () => {
  const c = one("usdc-perc"), m = VersionedTransaction.deserialize(bytes(String(c.order["transaction"]))).message;
  expect(() => swapCalls(m, [])).toThrow();
  const from = new PublicKey(c.wallet), plain = new TransactionMessage({ payerKey: from, recentBlockhash: "11111111111111111111111111111111", instructions: [SystemProgram.transfer({ fromPubkey: from, toPubkey: from, lamports: 1 })] }).compileToV0Message();
  expect(swapCalls(plain, [])).toMatchObject({ payer: c.wallet, signers: [c.wallet] });
});
