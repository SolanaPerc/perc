// Opens PERC's three metric feeds on Solana mainnet and the project's market on each, with the site's own server
// code: the deploy wallet buys a little USDC, opens each feed with its first post, launches each market with a pool of
// one USDC, lists it, and a test trader makes one small round trip on the holders market. Every transaction is
// rehearsed on Solana before it is sent; a step already recorded is not sent again. Real money, the owner's word of
// 28 Dec 2026 23:57 UTC and 29 Dec 00:00 UTC ("just do 1 usdc pools").
// Usage: bun scripts/perc-metric/open.ts [state file]   (needs PERC_MAINNET_SEED, HELIUS_API_KEY and the database keys)
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, VersionedTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import * as T from "../../src/lib/perp-trade-tx";
import * as R from "../../src/lib/perp-trade";
import * as X from "../../src/lib/perc-metric";
import { PERC_MAINNET_USDC } from "../../src/lib/perc-mainnet";
import { PERC_SOL_MINT, PERC_SWAP_API, PERC_SWAP_SLIPPAGE_BPS, percPoolParts, percSwapRead, type PercSwapQuote } from "../../src/lib/perp-network";
import { confirmPercMarket, confirmPercPool } from "../../src/lib/perp-markets.server";
import { ensurePercMemeFeed, preparePercMemeLaunch, preparePercMemeOrder } from "../../src/lib/perc-meme.server";

const file = process.argv[2] ?? "/tmp/perc-metric-open/state.json", seed = process.env["PERC_MAINNET_SEED"], raw = process.env["HELIUS_API_KEY"]?.trim();
if (!seed || !raw) throw new Error("PERC_MAINNET_SEED and HELIUS_API_KEY must be set.");
const derived = async (tag: string) => Keypair.fromSeed(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${tag}:${seed}`))));
const conn = new Connection(`https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(raw.match(/api-key=([^&\s]+)/)?.[1] ?? raw)}`, "confirmed");
if ((await conn.getGenesisHash()) !== "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d") throw new Error("This script is for mainnet.");
const op = await derived("perc-mainnet-deployer-v1"), trader = await derived("perc-mainnet-test-trader-v2");
if (op.publicKey.toBase58() !== X.PERC_METRIC_LAUNCHER) throw new Error("The deploy wallet is not the metric launcher.");
const COIN = new PublicKey(PERC_MAINNET_USDC), PROGRAM = new PublicKey(X.PERC_METRIC_PROGRAM!), POOL = X.PERC_METRIC_POOL, parts = percPoolParts(POOL, POOL);
const SWAP_LAMPORTS = 80_000_000n, TRADER_SOL = 8_000_000, TRADER_USDC = 400_000n, DEPOSIT = 300_000n;
type State = { keys: Record<string, number[]>; done: Record<string, string> };
const state: State = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { keys: {}, done: {} };
const save = () => writeFileSync(file, JSON.stringify(state), { mode: 0o600 });
const key = (n: string) => { if (!state.keys[n]) { state.keys[n] = [...Keypair.generate().secretKey]; save(); } return Keypair.fromSecretKey(Uint8Array.from(state.keys[n]!)); };
const held = async (who: PublicKey) => BigInt((await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(COIN, who)).catch(() => null))?.value.amount ?? "0");
const bytes = async (k: PublicKey) => { const a = await conn.getAccountInfo(k); return a ? new Uint8Array(a.data) : null; };
async function settle(sig: string, last: number): Promise<void> {
  for (;;) { const s = (await conn.getSignatureStatuses([sig])).value[0]; if (s?.err) throw new Error(`failed on chain: ${JSON.stringify(s.err)}`); if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized")) return;
    if ((await conn.getBlockHeight("confirmed")) > last) throw new Error("expired without landing"); await new Promise((r) => setTimeout(r, 1200)); }
}
/** Rehearses a fully signed transaction, then sends it once. */
async function send(name: string, tx: Transaction, last: number): Promise<string> {
  const sim = await conn.simulateTransaction(tx);
  if (sim.value.err) { const text = JSON.stringify(sim.value.err) + (sim.value.logs ?? []).join(" "), code = R.percRefusalCode(text); throw new Error(`${name}: rehearsal refused ${code ? `${code} ${R.percRefusal(code)}` : text.slice(0, 900)}`); }
  const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true });
  await settle(sig, last); state.done[name] = sig; save(); console.log(`ok   ${name} ${sig}`); return sig;
}
async function step(name: string, build: () => Promise<{ ixs: TransactionInstruction[]; signers: Keypair[] }>): Promise<string> {
  if (state.done[name]) { console.log(`done ${name}`); return state.done[name]!; }
  const { ixs, signers } = await build(), latest = await conn.getLatestBlockhash("confirmed"), tx = new Transaction().add(...ixs);
  tx.feePayer = signers[0]!.publicKey; tx.recentBlockhash = latest.blockhash; tx.sign(...signers);
  return send(name, tx, latest.lastValidBlockHeight);
}
const fromServer = (b64: string) => Transaction.from(Buffer.from(b64, "base64"));
console.log(`launcher ${op.publicKey.toBase58()} ${(await conn.getBalance(op.publicKey)) / 1e9} SOL · trader ${trader.publicKey.toBase58()} · pool ${R.percMoney(POOL)} USDC each (total ${R.percMoney(parts.total)})`);

// 1. Buy USDC with SOL, only if the launcher holds too little.
const need = parts.total * 3n + TRADER_USDC;
if (!state.done["swap"] && (await held(op.publicKey)) < need) {
  const quote = (await (await fetch(`${PERC_SWAP_API}/quote?inputMint=${PERC_SOL_MINT}&outputMint=${PERC_MAINNET_USDC}&amount=${SWAP_LAMPORTS}&slippageBps=${PERC_SWAP_SLIPPAGE_BPS}`)).json()) as PercSwapQuote, q = percSwapRead(quote, SWAP_LAMPORTS, PERC_MAINNET_USDC);
  if (!q.ok) throw new Error(q.error);
  if (q.atLeast < need) throw new Error(`the swap would deliver ${R.percMoney(q.atLeast)} USDC, short of ${R.percMoney(need)}`);
  const built = (await (await fetch(`${PERC_SWAP_API}/swap`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ quoteResponse: quote, userPublicKey: op.publicKey.toBase58(), wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true }) })).json()) as { swapTransaction?: string };
  const tx = VersionedTransaction.deserialize(Buffer.from(built.swapTransaction!, "base64"));
  if (tx.message.header.numRequiredSignatures !== 1 || !tx.message.staticAccountKeys[0]?.equals(op.publicKey)) throw new Error("swap not shaped as expected");
  const latest = await conn.getLatestBlockhash("confirmed"); tx.message.recentBlockhash = latest.blockhash; tx.sign([op]);
  const before = await held(op.publicKey), solBefore = await conn.getBalance(op.publicKey), sim = await conn.simulateTransaction(tx, { accounts: { encoding: "base64", addresses: [op.publicKey.toBase58()] } });
  if (sim.value.err) throw new Error(`swap rehearsal refused ${JSON.stringify(sim.value.err)}`);
  if (BigInt(solBefore - (sim.value.accounts?.[0]?.lamports ?? 0)) > SWAP_LAMPORTS + 2_500_000n) throw new Error("swap would spend more SOL than stated");
  const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true }); await settle(sig, latest.lastValidBlockHeight);
  state.done["swap"] = sig; save(); console.log(`ok   swap ${Number(SWAP_LAMPORTS) / 1e9} SOL -> ${R.percMoney((await held(op.publicKey)) - before)} USDC ${sig}`);
}

// 2. Each feed: open it at the addresses its terms give, post its first reading, launch and list its market.
const markets: Record<string, { market: string; dex: string; cfg: string; rules: string; pool: string }> = {};
const only = process.env["ONLY"];
for (const m of X.PERC_METRICS) {
  if (only && m.key !== only) continue;
  const id = Buffer.from(X.percMetricId(m)), [feed, feedBump] = PublicKey.findProgramAddressSync([Buffer.from("feed"), id], PROGRAM), [spec, specBump] = PublicKey.findProgramAddressSync([Buffer.from("spec"), id], PROGRAM);
  if (feed.toBase58() !== m.feed || spec.toBase58() !== m.spec) throw new Error(`${m.key}: addresses do not follow from the terms`);
  if (!(await conn.getAccountInfo(feed))) await step(`${m.key} open feed`, async () => ({ signers: [op], ixs: [new TransactionInstruction({ programId: PROGRAM, data: Buffer.from(X.percMetricOpenData(m, feedBump, specBump)),
    keys: [{ pubkey: op.publicKey, isSigner: true, isWritable: true }, { pubkey: feed, isSigner: false, isWritable: true }, { pubkey: spec, isSigner: false, isWritable: true }, { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }] })] }));
  const dex = key(`${m.key}-dex`), market = key(`${m.key}-market`), cfg = key(`${m.key}-cfg`), rules = key(`${m.key}-rules`);
  const names = ["first post", "launch 1/3 exchange + market", "launch 2/3 price link + pool funds", "launch 3/3 pool rules + open"].map((n) => `${m.key} ${n}`);
  if (!state.done[names[3]!]) {
    // The server builds all four with one blockhash; each is rehearsed and sent only after the one before it landed.
    for (let attempt = 0; attempt < 4 && !state.done[names[3]!]; attempt++) {
      const made = await preparePercMemeLaunch({ mint: m.feed, payer: op.publicKey.toBase58(), name: m.name, symbol: m.symbol, leverage: m.leverage, feeBps: m.feeBps, burn: false, poolSize: POOL.toString(), dex: dex.publicKey.toBase58(), market: market.publicKey.toBase58(), cfg: cfg.publicKey.toBase58(), rules: rules.publicKey.toBase58() }, { skipInitialRehearsals: !!state.done[names[1]!] });
      const txs = made.transactions.map(fromServer), extra = [[], [dex, market], [cfg], [rules]] as const;
      console.log(`     ${m.key}: starting price $${Number(made.priceE6) / 1e6}`);
      for (const [i, tx] of txs.entries()) {
        if (state.done[names[i]!] && i > 0) continue;
        if (i === 0 && state.done[names[1]!]) continue;
        tx.partialSign(op, ...extra[i]!);
        try { await send(names[i]!, tx, made.lastValidBlockHeight); } catch (e) { if (/expired|Blockhash/i.test((e as Error).message)) { console.log(`     ${names[i]}: ${(e as Error).message}; building again`); break; } throw e; }
      }
    }
    if (!state.done[names[3]!]) throw new Error(`${m.key}: launch did not finish`);
  }
  const pool = await T.percAccountOf(op.publicKey, dex.publicKey);
  if (!state.done[`${m.key} listed`]) {
    const a = await confirmPercMarket(state.done[names[1]!]!); if (!a.ok) throw new Error(`${m.key} listing: ${a.error}`);
    const b = await confirmPercPool(market.publicKey.toBase58(), cfg.publicKey.toBase58(), rules.publicKey.toBase58(), m.feed); if (!b.ok) throw new Error(`${m.key} pool listing: ${b.error}`);
    state.done[`${m.key} listed`] = market.publicKey.toBase58(); save(); console.log(`ok   ${m.key} listed ${market.publicKey.toBase58()}`);
  }
  markets[m.key] = { market: market.publicKey.toBase58(), dex: dex.publicKey.toBase58(), cfg: cfg.publicKey.toBase58(), rules: rules.publicKey.toBase58(), pool: pool.toBase58() };
}

// 3. One small round trip on the holders market, through the same server path the trade screen calls.
const H = markets["holders"]!, feedH = X.percMetric("holders")!.feed;
const K: T.PercMarketKeys = { dex: new PublicKey(H.dex), market: new PublicKey(H.market), cfg: new PublicKey(H.cfg), rules: new PublicKey(H.rules), pool: new PublicKey(H.pool), feed: new PublicKey(feedH) };
await step("fund trader", async () => ({ signers: [op], ixs: [SystemProgram.transfer({ fromPubkey: op.publicKey, toPubkey: trader.publicKey, lamports: TRADER_SOL }), createAssociatedTokenAccountIdempotentInstruction(op.publicKey, getAssociatedTokenAddressSync(COIN, trader.publicKey), trader.publicKey, COIN), createTransferInstruction(getAssociatedTokenAddressSync(COIN, op.publicKey), getAssociatedTokenAddressSync(COIN, trader.publicKey), op.publicKey, TRADER_USDC)] }));
const acct = await T.percAccountOf(trader.publicKey, K.dex), start = (await held(trader.publicKey)) + (state.done["deposit"] && !state.done["withdraw"] ? DEPOSIT : 0n);
await step("deposit", async () => ({ signers: [trader], ixs: await T.percDepositInstructions(K, { wallet: trader.publicKey, units: DEPOSIT, accountRent: await conn.getMinimumBalanceForRentExemption(R.PERC_PORTFOLIO_SIZE) }) }));
const now = async () => ({ me: R.percReadPortfolio(await bytes(acct)), pool: R.percReadPortfolio(await bytes(K.pool))!, m: R.percReadMarket(await bytes(K.market))!, rules: R.percReadPoolRules(await bytes(K.rules))! });
const show = async (label: string) => { const s = await now(), leg = s.me?.legs[0]; console.log(`     ${label}: position ${leg ? `${leg.long ? "long" : "short"} ${R.percQty(leg.size)}` : "none"} · free ${R.percMoney(s.me?.capital ?? 0n)} USDC · mark $${R.percPrice(s.m.mark)} · pool ${R.percMoney(s.pool.capital)} USDC · largest order ${R.percQty(s.rules.maxFillQty)}`); };
async function order(name: string, long: boolean, qty: bigint) {
  if (state.done[name]) { console.log(`done ${name}`); return; }
  const made = await preparePercMemeOrder({ wallet: trader.publicKey.toBase58(), market: H.market, long, qty: qty.toString(), slippageBps: 500 });
  if (!made.ok) throw new Error(`${name}: ${made.error}`);
  const tx = fromServer(made.transaction); tx.partialSign(trader);
  console.log(`     ${name}: rehearsed fill ${made.fill ? `${R.percQty(BigInt(made.fill.qty))} at $${R.percPrice(BigInt(made.fill.price))}` : "not read"}`);
  await send(name, tx, made.lastValidBlockHeight);
}
await show("before");
const qty = ((await now()).rules.maxFillQty * 8n) / 10n;
await order("open long", true, qty); await show("after open");
await new Promise((r) => setTimeout(r, 1500));
if (!state.done["close long"]) { const leg = (await now()).me?.legs[0]; if (leg) await order("close long", !leg.long, leg.size); }
await show("after close");
if (!state.done["withdraw"]) {
  const s = await now();
  if (s.me!.flatLegs.length > 0) { const made = await ensurePercMemeFeed(feedH, trader.publicKey.toBase58()), post = fromServer(made.transaction); post.partialSign(trader); await send("withdraw post", post, made.lastValidBlockHeight); }
  let sent = false;
  for (const updatePrice of [true, false]) {
    try { await step("withdraw", async () => ({ signers: [trader], ixs: T.percWithdrawInstructions(K, { wallet: trader.publicKey, account: acct, units: s.me!.capital, updatePrice, open: false, unpaid: s.me!.flatLegs.length > 0 }) })); sent = true; break; }
    catch (e) { console.log(`     withdraw (${updatePrice ? "with" : "without"} a price update): ${(e as Error).message.slice(0, 200)}`); }
  }
  if (!sent) throw new Error("withdraw did not pass its rehearsal");
}
const end = await held(trader.publicKey);
console.log(`trader started with ${R.percMoney(start)} USDC, ends with ${R.percMoney(end)} USDC: change ${R.percMoney(end - start)} USDC (fees and the pool's spread)`);
const feeds = Object.fromEntries(await Promise.all(X.PERC_METRICS.map(async (m) => { const s = X.percMetricReadSpec(await bytes(new PublicKey(m.spec))); return [m.key, s ? { value: s.value.toString(), priceUsd: (Number(s.price) / 1e6).toFixed(2), posts: s.posts.toString(), evidence: s.evidence } : null] as const; })));
const out = { at: new Date().toISOString(), network: "Solana mainnet", program: X.PERC_METRIC_PROGRAM, launcher: op.publicKey.toBase58(), trader: trader.publicKey.toBase58(), poolUsdc: R.percMoney(POOL), markets, feeds, traderChangeUsdc: R.percMoney(end - start), receipts: state.done };
writeFileSync(new URL("./open-receipts.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
console.log("ALL DONE");
