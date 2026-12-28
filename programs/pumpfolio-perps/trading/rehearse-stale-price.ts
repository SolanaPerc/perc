// Reproduces upstream issue #405 (fixed upstream by ce7c2e34, after the revision PERC deployed) on the private copy of
// Solana that start-private-chain.sh sets up with PERC_FEED_SETTER_SO: the unchanged mainnet engine, a copied price
// account this script rewrites. In a market with open positions whose price is so low that one allowed step rounds
// to zero, every price update succeeds, the market price never moves, and the price still counts as fresh.
//   A  10x market at 150 units ($0.00015): the step is floor(150 x 50 / 10000) = 0 at any update spacing.
//   B  control, the same market at 15,000 units: the price walks to the feed.
//   C  10x market at 300 units: the step is 1 when updates are 2+ slots apart and 0 one slot after the last update.
// Never sends to mainnet.
import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, ComputeBudgetProgram, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotent, mintTo } from "@solana/spl-token";
import { readFileSync, writeFileSync } from "node:fs";
import * as T from "../../../src/lib/perp-trade-tx";
import * as R from "../../../src/lib/perp-trade";
import { parseMarket } from "../client/lean/parsers";
import { startWindDown } from "../client/lean/instructions";
import { PERC_DEX_SIZE, PERC_MARKET_SIZE, PERC_PROGRAM } from "../../../src/lib/perp-launch";
const conn = new Connection("http://127.0.0.1:8899", "confirmed"), feed = R.percFeed("SOL")!, FEED = new PublicKey(feed.feed), COIN = new PublicKey(R.PERC_TEST_COIN), PYTH = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
if ((await conn.getGenesisHash()) === "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d") throw new Error("REFUSED: this is mainnet.");
let ok = true; const out: Record<string, unknown> = {};
const check = (name: string, pass: boolean, note = "") => { console.log(`${pass ? "ok  " : "FAIL"} ${name}${note ? ` · ${note}` : ""}`); if (!pass) ok = false; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function send(ixs: TransactionInstruction[], signers: Keypair[]): Promise<{ ok: boolean; code: number | null; sig?: string; text?: string }> {
  const tx = new Transaction().add(...ixs); tx.feePayer = signers[0]!.publicKey; tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash; tx.sign(...signers);
  try { const sig = await conn.sendRawTransaction(tx.serialize()); const res = await conn.confirmTransaction(sig, "confirmed"); if (res.value.err) throw new Error(JSON.stringify(res.value.err)); return { ok: true, code: null, sig }; }
  catch (e) { const text = (e as Error).message + JSON.stringify((e as { logs?: unknown }).logs ?? ""); return { ok: false, code: R.percRefusalCode(text), text: text.slice(0, 300) }; }
}
const must = async (name: string, ixs: TransactionInstruction[], signers: Keypair[]) => { const r = await send(ixs, signers); if (!r.ok) { console.log("FAIL", name, r.code, r.text); ok = false; throw new Error(name); } };
const op = Keypair.generate(), trader = Keypair.generate(), stranger = Keypair.generate();
for (const k of [op, trader, stranger]) await conn.confirmTransaction(await conn.requestAirdrop(k.publicKey, 20 * LAMPORTS_PER_SOL));
const auth = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync("/tmp/probe/r/auth.json", "utf8"))));
for (const [who, n] of [[op, 400], [trader, 100]] as const) await mintTo(conn, op, COIN, await createAssociatedTokenAccountIdempotent(conn, op, COIN, who.publicKey), auth, BigInt(n) * 1_000_000n);
const expo = -Buffer.from((await conn.getAccountInfo(FEED))!.data).readInt32LE(89);
const poke = (offset: number, bytes: Buffer) => { const d = Buffer.alloc(4 + bytes.length); d.writeUInt32LE(offset, 0); bytes.copy(d, 4); return new TransactionInstruction({ programId: PYTH, keys: [{ pubkey: FEED, isSigner: false, isWritable: true }], data: d }); };
/** Rewrites the copied price account: `units` in the engine's 6-decimal units (omit to keep the price), stamped just ahead of the chain's clock. */
async function setFeed(units?: bigint): Promise<void> {
  const now = BigInt((await conn.getBlockTime(await conn.getSlot("confirmed"))) ?? Math.floor(Date.now() / 1000)), t = Buffer.alloc(16); t.writeBigInt64LE(now + 20n, 0); t.writeBigInt64LE(now + 19n, 8);
  const ixs = [poke(93, t)];
  if (units !== undefined) { const p = Buffer.alloc(16), raw = units * 10n ** BigInt(expo - 6); p.writeBigInt64LE(raw, 0); p.writeBigUInt64LE(raw / 1000n, 8); ixs.push(poke(73, p)); }
  await must("set the copied price", ixs, [op]);
}
const rent = (n: number) => conn.getMinimumBalanceForRentExemption(n);
type Mk = { K: { dex: PublicKey; market: PublicKey; cfg: PublicKey; rules: PublicKey; pool: PublicKey; feed: PublicKey }; acct: PublicKey };
const read = async (m: Mk) => parseMarket(Buffer.from((await conn.getAccountInfo(m.K.market))!.data));
/** A 10x pool-backed market launched at `units` with the feed at the same price, and a trader long about $15 of it. */
async function market(units: bigint): Promise<Mk> {
  await setFeed(units);
  const dex = Keypair.generate(), mkt = Keypair.generate(), cfg = Keypair.generate(), rules = Keypair.generate();
  const L = await T.percTradableLaunch({ name: "Cheap coin", symbol: "SOL", price: Number(units) / 1e6, leverage: 10, feeBps: 10 }, feed, { payer: op.publicKey, dex: dex.publicKey, market: mkt.publicKey, cfg: cfg.publicKey, rules: rules.publicKey }, { dex: await rent(PERC_DEX_SIZE), market: await rent(PERC_MARKET_SIZE), cfg: await rent(R.PERC_ADAPTER_CFG_SIZE), account: await rent(R.PERC_PORTFOLIO_SIZE), rules: await rent(R.PERC_AMM_CTX_SIZE) }, 100_000_000n);
  await must("launch", L.market, [op, dex, mkt]); await must("price link + pool", L.pool, [op, cfg]); await must("pool rules", L.open, [op, rules]);
  const K = { dex: dex.publicKey, market: mkt.publicKey, cfg: cfg.publicKey, rules: rules.publicKey, pool: L.poolAccount, feed: FEED }, acct = await T.percAccountOf(trader.publicKey, dex.publicKey);
  await must("trader deposits 10", await T.percDepositInstructions(K, { wallet: trader.publicKey, units: 10_000_000n, accountRent: await rent(R.PERC_PORTFOLIO_SIZE) }), [trader]);
  await must("trader goes long about $15", T.percOrderInstructions(K, { trader: trader.publicKey, account: acct, long: true, qty: (15_000_000n * 1_000_000n) / units, worstPrice: R.percWorstPrice(units, true, 100), updatePrice: false, traderOpen: false, poolOpen: false }), [trader]);
  return { K, acct };
}
/** `count` price updates by a stranger. `gap` ms between sends; 0 fires them without waiting, so some land one slot after the last. */
async function cranks(m: Mk, count: number, gap: number): Promise<{ good: number[]; refused: number }> {
  const sigs: Promise<{ ok: boolean; sig?: string }>[] = [];
  for (let i = 0; i < count; i++) {
    const ixs = [ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 + i }), T.percUpdatePrice({ cfg: m.K.cfg, market: m.K.market, feed: FEED })];
    if (gap > 0) { sigs.push(Promise.resolve(await send(ixs, [stranger]))); await sleep(gap); } else { sigs.push(send(ixs, [stranger])); await sleep(120); }
    if (i % 20 === 19) await setFeed();
  }
  const done = await Promise.all(sigs), good: number[] = [];
  for (const d of done) if (d.ok && d.sig) { const t = await conn.getTransaction(d.sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }); if (t) good.push(t.slot); }
  return { good: good.sort((a, b) => a - b), refused: done.filter((d) => !d.ok).length };
}
const gaps = (slots: number[], from: bigint) => slots.map((s, i) => s - (i ? slots[i - 1]! : Number(from)));

// ---- A: below the threshold
{
  const m = await market(150n), before = await read(m);
  check("A: market open at 150 units with a long position", before.markPrice === 150n && before.oiLong > 0n && before.maxMoveBps === 50n, `step ${before.maxMoveBps} bps`);
  await setFeed(195n);
  const c = await cranks(m, 12, 1300), after = await read(m);
  check("A: the feed is 30% higher and every price update succeeds", c.good.length === 12 && c.refused === 0, `${c.good.length} went through, ${c.refused} refused`);
  check("A: the market price did not move", after.markPrice === 150n, `still ${after.markPrice}, feed 195`);
  check("A: the unmoved price counts as fresh", after.lastOracleSlot === BigInt(c.good.at(-1)!) && after.lastOracleSlot > before.lastOracleSlot, `last update slot ${before.lastOracleSlot} -> ${after.lastOracleSlot}`);
  const wind = await send([startWindDown(new PublicKey(PERC_PROGRAM), { market: m.K.market })], [stranger]);
  check("A: winding the market down for a stale price is refused", !wind.ok && wind.code === 105, `code ${wind.code}`);
  const close = await send(T.percOrderInstructions(m.K, { trader: trader.publicKey, account: m.acct, long: false, qty: (15_000_000n * 1_000_000n) / 150n, worstPrice: R.percWorstPrice(150n, false, 100), updatePrice: true, traderOpen: true, poolOpen: true }), [trader]);
  console.log(`     trader closing the long: ${close.ok ? "went through at the unmoved price (the 30% gain is not paid)" : `refused, code ${close.code}`}`);
  out["A"] = { mark: [150, Number(after.markPrice)], feed: 195, updates: c.good.length, slotGaps: gaps(c.good, before.lastOracleSlot), windDownCode: wind.code, close: close.ok ? "filled at old price" : close.code };
}
// ---- B: control
{
  const m = await market(15_000n), before = await read(m);
  await setFeed(19_500n);
  const c = await cranks(m, 12, 1300), after = await read(m);
  check("B (control): at 15,000 units the same updates move the price toward the feed", c.good.length > 0 && after.markPrice > before.markPrice, `${before.markPrice} -> ${after.markPrice} in ${c.good.length} updates`);
  out["B"] = { mark: [Number(before.markPrice), Number(after.markPrice)], feed: 19_500, updates: c.good.length };
}
// ---- C: the band where update spacing decides
{
  const m = await market(300n), before = await read(m);
  await setFeed(390n);
  const fast = await cranks(m, 60, 0), mid = await read(m), g = gaps(fast.good, before.lastOracleSlot), moved = g.filter((x) => x >= 2).length, stuck = g.filter((x) => x === 1).length;
  check("C: updates one slot after the last one succeed and move nothing; the others move one unit", mid.markPrice === 300n + BigInt(moved) && stuck > 0, `${stuck} one-slot updates, ${moved} spaced updates, price 300 -> ${mid.markPrice}`);
  const slow = await cranks(m, 10, 1300), after = await read(m), g2 = gaps(slow.good, mid.lastOracleSlot);
  check("C: updates 2+ slots apart each move the price one unit", g2.every((x) => x >= 2) && after.markPrice === mid.markPrice + BigInt(slow.good.length), `${mid.markPrice} -> ${after.markPrice} in ${slow.good.length} updates`);
  out["C"] = { fast: { sent: 60, succeeded: fast.good.length, oneSlotAfter: stuck, spaced: moved, mark: [300, Number(mid.markPrice)] }, slow: { succeeded: slow.good.length, mark: [Number(mid.markPrice), Number(after.markPrice)] }, feed: 390 };
}
out["ok"] = ok; writeFileSync(new URL("./rehearse-stale-price-result.json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
console.log(ok ? "ALL OK" : "SOMETHING FAILED");
