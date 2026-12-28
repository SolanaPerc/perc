// A PERC market on a number that is not a coin price, on the private copy of Solana (start-private-chain.sh with
// PERC_METRIC_SO=<perc_metric.so> PERC_METRIC_ID=<any address>): the unchanged mainnet engine reading a feed of
// PERC's metric-feed program (programs/perc-metric). Every order carries a post that renews the number; a post that
// moves it waits and goes one step. The poster key signs private-chain transactions only. Never sends to mainnet.
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { readFileSync, writeFileSync } from "node:fs";
import { createAssociatedTokenAccountIdempotent, mintTo } from "@solana/spl-token";
import * as T from "../../../src/lib/perp-trade-tx";
import * as R from "../../../src/lib/perp-trade";
import * as M from "../../../src/lib/perc-meme";
import * as X from "../../../src/lib/perc-metric";
import { PERC_DEX_SIZE, PERC_MARKET_SIZE } from "../../../src/lib/perp-launch";
const conn = new Connection("http://127.0.0.1:8899", "confirmed"), COIN = new PublicKey(R.PERC_TEST_COIN), PROGRAM = new PublicKey(process.env["PERC_METRIC_ID"]!);
if ((await conn.getGenesisHash()) === "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d") throw new Error("REFUSED: this is mainnet.");
const seed = process.env["PERC_MAINNET_SEED"]; if (!seed) throw new Error("PERC_MAINNET_SEED is not set.");
const poster = Keypair.fromSeed(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${X.PERC_METRIC_POSTER_TAG}:${seed}`))));
if (poster.publicKey.toBase58() !== X.PERC_METRIC_POSTER) throw new Error("Poster key does not match the program's.");
const u = (n: number) => BigInt(Math.round(n * 1e6));
let ok = true; const results: { step: string; pass: boolean; note: string }[] = [];
const note = (step: string, pass: boolean, text = "") => { console.log(`${pass ? "ok  " : "FAIL"} ${step}${text ? ` · ${text}` : ""}`); results.push({ step, pass, note: text }); if (!pass) ok = false; };
/** Sends. `refuse` is the metric program's own refusal expected (a number), or true for any refusal. */
async function send(name: string, ixs: TransactionInstruction[], signers: Keypair[], refuse?: number | true) {
  const tx = new Transaction().add(...ixs); tx.feePayer = signers[0]!.publicKey; tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash; tx.sign(...signers);
  try { const sig = await conn.sendRawTransaction(tx.serialize()); const res = await conn.confirmTransaction(sig, "confirmed"); if (res.value.err) throw new Error(JSON.stringify(res.value.err));
    note(name, refuse === undefined, refuse === undefined ? "" : "went through"); }
  catch (e) { const text = (e as Error).message + JSON.stringify((e as { logs?: unknown }).logs ?? ""), m = /custom program error: 0x([0-9a-f]+)/i.exec(text), code = m ? parseInt(m[1]!, 16) : null;
    if (refuse === undefined) note(name, false, text.slice(0, 600));
    else if (refuse === true) note(name, true, `refused${code === null ? "" : ` ${code}`}`);
    else note(name, code === refuse, code === refuse ? `refused ${code}: ${X.PERC_METRIC_REFUSALS[code]}` : `refused with ${code} instead of ${refuse}: ${text.slice(0, 300)}`); }
}
const bytes = async (k: PublicKey) => { const a = await conn.getAccountInfo(k); return a ? { owner: a.owner.toBase58(), data: new Uint8Array(a.data) } : null; };
const op = Keypair.generate(), trader = Keypair.generate(), stranger = Keypair.generate();
for (const k of [op, trader, stranger]) await conn.confirmTransaction(await conn.requestAirdrop(k.publicKey, 5 * LAMPORTS_PER_SOL));
const auth = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync("/tmp/probe/r/auth.json", "utf8"))));
for (const [who, n] of [[op, 200], [trader, 500]] as const) await mintTo(conn, op, COIN, await createAssociatedTokenAccountIdempotent(conn, op, COIN, who.publicKey), auth, BigInt(n) * 1_000_000n);

// The holders feed, with its real terms: one holder is a cent, a post moves the number by 2% at most, one move per 150 slots.
const terms = X.percMetric("holders")!, id = Buffer.from(X.percMetricId(terms));
const [FEED, feedBump] = PublicKey.findProgramAddressSync([Buffer.from("feed"), id], PROGRAM), [SPEC, specBump] = PublicKey.findProgramAddressSync([Buffer.from("spec"), id], PROGRAM);
const openKeys = (payer: PublicKey, feed = FEED, spec = SPEC) => [{ pubkey: payer, isSigner: true, isWritable: true }, { pubkey: feed, isSigner: false, isWritable: true }, { pubkey: spec, isSigner: false, isWritable: true }, { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }];
const openFeed = (payer: PublicKey) => new TransactionInstruction({ programId: PROGRAM, keys: openKeys(payer), data: Buffer.from(X.percMetricOpenData(terms, feedBump, specBump)) });
let VALUE = 5_000n, shot = 0;
const evidence = () => X.percMetricEvidence({ metric: "holders", id: id.toString("hex"), value: VALUE.toString(), at: new Date(0).toISOString(), slot: String(++shot), inputs: { rehearsal: "private chain, made-up holder count" } });
const post = (value = VALUE, by = poster.publicKey) => new TransactionInstruction({ programId: PROGRAM, keys: [{ pubkey: by, isSigner: true, isWritable: false }, { pubkey: FEED, isSigner: false, isWritable: true }, { pubkey: SPEC, isSigner: false, isWritable: true }], data: Buffer.from(X.percMetricPostData(value, evidence())) });
const price = () => VALUE * terms.unit;
const waitSlots = async (n: number) => { const from = await conn.getSlot(); while ((await conn.getSlot()) - from < n) await new Promise((r) => setTimeout(r, 2000)); };

await send("open the holders feed at the addresses its terms give", [openFeed(op.publicKey)], [op]);
await send("open it a second time", [openFeed(stranger.publicKey)], [stranger], 4);
// The same addresses with looser terms: the addresses do not follow from them.
await send("looser terms at the same addresses", [new TransactionInstruction({ programId: PROGRAM, keys: openKeys(stranger.publicKey), data: Buffer.from(X.percMetricOpenData({ ...terms, maxMoveBps: 2_500n }, feedBump, specBump)) })], [stranger], true);
await send("a stranger posts a number", [post(99n, stranger.publicKey)], [stranger], 1);
await send("the poster posts 5,000 holders ($50.00)", [post()], [op, poster]);
const first = X.percMetricReadFeed((await bytes(FEED))!.data)!, spec0 = X.percMetricReadSpec((await bytes(SPEC))!.data)!;
note("the feed holds $50.00 in the engine's layout, owned by the metric program", first.price === 50_000_000n && (await bytes(FEED))!.owner === PROGRAM.toBase58(), `price ${first.price} slot ${first.slot}`);
note("the chain holds the feed's terms and the hash of the definition", spec0.id === id.toString("hex") && spec0.definitionHash === X.percMetricHex(X.percMetricDefinitionHash(terms)) && spec0.unit === terms.unit && spec0.maxMoveBps === terms.maxMoveBps && spec0.minSlots === terms.minSlots);

const dex = Keypair.generate(), market = Keypair.generate(), cfg = Keypair.generate(), rules = Keypair.generate(), link = M.percMemeLink("HOLDERS", FEED.toBase58());
const rent = (n: number) => conn.getMinimumBalanceForRentExemption(n);
const L = await T.percTradableLaunch({ name: "PERC holders test", symbol: "HOLDERS", price: Number(price()) / 1e6, leverage: 5, feeBps: 30 }, link, { payer: op.publicKey, dex: dex.publicKey, market: market.publicKey, cfg: cfg.publicKey, rules: rules.publicKey },
  { dex: await rent(PERC_DEX_SIZE), market: await rent(PERC_MARKET_SIZE), cfg: await rent(R.PERC_ADAPTER_CFG_SIZE), account: await rent(R.PERC_PORTFOLIO_SIZE), rules: await rent(R.PERC_AMM_CTX_SIZE) }, 100n * 1_000_000n);
await send("launch 1/3 exchange + market on the unchanged mainnet engine", L.market, [op, dex, market]);
await send("launch 2/3 price link to the metric feed + pool funds", [post(), ...L.pool], [op, poster, cfg]);
await send("launch 3/3 pool rules + open", [post(), ...L.open], [op, poster, rules]);
const K = { dex: dex.publicKey, market: market.publicKey, cfg: cfg.publicKey, rules: rules.publicKey, pool: L.poolAccount, feed: FEED };
const acct = await T.percAccountOf(trader.publicKey, dex.publicKey);
await send("open account + deposit 50", await T.percDepositInstructions(K, { wallet: trader.publicKey, units: u(50), accountRent: await rent(R.PERC_PORTFOLIO_SIZE) }), [trader]);
const state = async () => ({ me: R.percReadPortfolio((await bytes(acct))?.data), pool: R.percReadPortfolio((await bytes(K.pool))!.data)!, m: R.percReadMarket((await bytes(K.market))!.data)! });
async function order(name: string, long: boolean, units: number, o: { fresh?: boolean; refuse?: true } = {}) {
  const s = await state(), mine = s.me!.legs[0] ?? null, plan = R.percOrder(long, u(units), mine ? { long: mine.long, size: mine.size } : null);
  const ixs = T.percOrderInstructions(K, { trader: trader.publicKey, account: acct, long, qty: plan.qty, worstPrice: R.percWorstPrice(price(), long, 500), updatePrice: true, traderOpen: s.me!.legs.length > 0, poolOpen: s.pool.legs.length > 0 });
  await send(name, o.fresh === false ? ixs : [post(), ...ixs], o.fresh === false ? [trader] : [trader, poster], o.refuse);
  const after = await state(), leg = after.me!.legs[0];
  console.log(`       position ${leg ? `${leg.long ? "long" : "short"} ${R.percQty(leg.size)}` : "none"} · free ${R.percMoney(after.me!.capital)} · mark ${R.percPrice(after.m.mark)}`);
  await new Promise((r) => setTimeout(r, 1200)); // the engine takes one price update per slot
}
const mine = async () => { const leg = (await state()).me!.legs[0]; return leg ? Number(leg.size) / 1e6 : 0; };
async function close(name: string) { for (let i = 0; i < 5 && (await mine()) > 0; i++) { const leg = (await state()).me!.legs[0]!; await order(`${name}${i ? ` (part ${i + 1})` : ""}`, !leg.long, Number(leg.size) / 1e6); } note(`${name}: nothing left open`, (await mine()) === 0); }
/** The market's own price follows the feed by one engine step per slot. */
async function follow() {
  let n = 0;
  for (; n < 30 && (await state()).m.mark !== price(); n++) { await send(`  price update ${n + 1}`, [post(), T.percUpdatePrice({ cfg: K.cfg, market: K.market, feed: FEED })], [stranger, poster]); await new Promise((r) => setTimeout(r, 600)); }
  note(`the market's price reached $${Number(price()) / 1e6} after ${n} updates`, (await state()).m.mark === price());
}

await order("long 0.2 units (about $10) with a post that renews the number", true, 0.2);
await order("a second order seconds later, with another renewing post", true, 0.1);
await send("a move right after the first post", [post(5_050n)], [op, poster], 7);
console.log("       waiting the feed's 150 slots…");
await waitSlots(152);
await send("a move of 2% and one holder more (5,101)", [post(5_101n)], [op, poster], 6);
VALUE = 5_100n;
await send("a move of exactly 2% (5,100 holders, $51.00)", [post()], [op, poster]);
await send("a second move in the same wait", [post(5_150n)], [op, poster], 7);
await follow();
await close("sell at $51.00 (closes the long)");
// Not a profit check: the pool quotes 1% from the feed each way, so a 2% rise about pays for the round trip.
console.log(`       free ${R.percMoney((await state()).me!.capital)} of 50 deposited after the round trip`);
console.log("       waiting past the price's lifetime (150 slots)…");
await waitSlots(Number(M.PERC_MEME_FEED_SLOTS) + 10);
await order("an order with no fresh post after the old one expired", true, 0.1, { fresh: false, refuse: true });
await order("the same order carrying a renewing post", true, 0.1);
await close("close it");
const s = await state();
await send(`withdraw everything free (${R.percMoney(s.me!.capital)})`, [post(), ...T.percWithdrawInstructions(K, { wallet: trader.publicKey, account: acct, units: s.me!.capital, updatePrice: true, open: false, unpaid: s.me!.flatLegs.length > 0 })], [trader, poster]);
const last = X.percMetricReadSpec((await bytes(SPEC))!.data)!;
note("the chain counts every post and holds the hash of the last snapshot", last.posts > 5n && last.value === VALUE && /^[0-9a-f]{64}$/.test(last.evidence), `${last.posts} posts`);
writeFileSync(new URL("./rehearse-metric-result.json", import.meta.url), JSON.stringify({ at: new Date().toISOString(), network: "private copy of Solana with the unchanged mainnet engine", program: { bytes: X.PERC_METRIC_BUILD.bytes, sha256: X.PERC_METRIC_BUILD.sha256 }, ok, passed: results.filter((r) => r.pass).length, of: results.length, results }, null, 1) + "\n");
console.log(ok ? "ALL OK" : "SOMETHING FAILED");
process.exit(ok ? 0 : 1);
