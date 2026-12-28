// A shared vault on the private copy of Solana that start-private-chain.sh sets up (the unchanged mainnet engine, the
// real SOL price account, stand-in USDC) with the engine author's vault program loaded from PERC_VAULT_SO. Two runs:
//   A  market launched above the feed, withdrawals wait: three depositors, a trader who is liquidated, a deposit at
//      the higher value, withdrawals asked for, refused early, paid after the wait, one paid out by a stranger.
//   B  withdrawals at once: the feed price rises 3% (the chain holds the test-only setter of trading/feed-setter at
//      the price program's address), the trader wins, a withdrawal and a deposit while capital backs the position,
//      and everyone out at the lower value.
// Never sends to mainnet.
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotent, mintTo, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { readFileSync, writeFileSync } from "node:fs";
import * as T from "../../../src/lib/perp-trade-tx";
import * as R from "../../../src/lib/perp-trade";
import * as V from "../../../src/lib/perc-vault-tx";
import { percPoolParts } from "../../../src/lib/perp-network";
import { percKeeperPass, type KeeperMove, type KeeperRpc } from "../../../src/lib/perp-keeper.server";
import { PERC_PROGRAM, PERC_DEX_SIZE, PERC_MARKET_SIZE } from "../../../src/lib/perp-launch";
const URL = "http://127.0.0.1:8899", conn = new Connection(URL, "confirmed"), feed = R.percFeed("SOL")!, FEED = new PublicKey(feed.feed), COIN = new PublicKey(R.PERC_TEST_COIN);
if ((await conn.getGenesisHash()) === "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d") throw new Error("REFUSED: this is mainnet.");
// PERC_VAULT_PATCHED=1: the program at PERC_VAULT_ID is the author's patched vault (320-byte vault account); run C then also runs.
const PATCHED = process.env["PERC_VAULT_PATCHED"] === "1", VAULT_SIZE = PATCHED ? V.PERC_VAULT_PATCHED.size : V.PERC_VAULT_SIZE;
const PV = new PublicKey(process.env["PERC_VAULT_ID"]!), ENGINE = new PublicKey(PERC_PROGRAM), MATCHER = new PublicKey(R.PERC_MATCHER);
const rpc: KeeperRpc = async <X>(method: string, params: unknown[]) => { const r = await (await fetch(URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json() as { result?: X; error?: { message: string } }; if (r.error) throw new Error(r.error.message); return r.result as X; };
let ok = true; const results: { run: string; step: string; pass: boolean; note: string }[] = []; let RUN = "";
const check = (name: string, pass: boolean, note = "") => { console.log(`${pass ? "ok  " : "FAIL"} ${name}${note ? ` · ${note}` : ""}`); results.push({ run: RUN, step: name, pass, note }); if (!pass) ok = false; };
const u = (n: number) => BigInt(Math.round(n * 1e6)), money = (n: bigint) => (Number(n) / 1e6).toFixed(6);
const refusal = (text: string): number | null => { const m = /custom program error: 0x([0-9a-f]+)/i.exec(text) ?? /"Custom":(\d+)/.exec(text); return m ? (m[0].includes("0x") ? parseInt(m[1]!, 16) : Number(m[1])) : null; };
async function attempt(ixs: TransactionInstruction[], signers: Keypair[]): Promise<{ ok: true } | { ok: false; code: number | null; text: string }> {
  const tx = new Transaction().add(...ixs); tx.feePayer = signers[0]!.publicKey; tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash; tx.sign(...signers);
  try { const sig = await conn.sendRawTransaction(tx.serialize()); const res = await conn.confirmTransaction(sig, "confirmed"); if (res.value.err) throw new Error(JSON.stringify(res.value.err)); return { ok: true }; }
  catch (e) { const text = (e as Error).message + JSON.stringify((e as { logs?: unknown }).logs ?? ""); return { ok: false, code: refusal(text), text }; }
}
/** Sends; a price update can collide with another in the same slot, so a failure is tried again a few times. */
async function send(name: string, ixs: TransactionInstruction[], signers: Keypair[]): Promise<boolean> {
  let last = "";
  for (let i = 0; i < 4; i++) { const r = await attempt(ixs, signers); if (r.ok) { check(name, true); return true; } last = `${r.code ?? ""} ${r.text.slice(0, 260)}`; await new Promise((x) => setTimeout(x, 500)); }
  check(name, false, last); return false;
}
/** Expects the program's own refusal `code`; any other failure is tried again, and going through is a failure. */
async function refused(name: string, code: number, ixs: TransactionInstruction[], signers: Keypair[]): Promise<void> {
  let seen: (number | null)[] = [];
  for (let i = 0; i < 4; i++) { const r = await attempt(ixs, signers); if (r.ok) { check(name, false, "went through"); return; } seen.push(r.code); if (r.code === code) { check(name, true, `refused ${code}${V.PERC_VAULT_REFUSALS[code] ? `: ${V.PERC_VAULT_REFUSALS[code]}` : ""}`); return; } await new Promise((x) => setTimeout(x, 500)); }
  check(name, false, `refused with ${seen.join(", ")} instead of ${code}`);
}
// The copied price account: its time is kept just ahead of the chain's clock, and `factor` moves its price.
const PYTH = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ"), clerk = Keypair.generate();
await conn.confirmTransaction(await conn.requestAirdrop(clerk.publicKey, 2 * LAMPORTS_PER_SOL));
const poke = (offset: number, bytes: Buffer) => { const d = Buffer.alloc(4 + bytes.length); d.writeUInt32LE(offset, 0); bytes.copy(d, 4); return new TransactionInstruction({ programId: PYTH, keys: [{ pubkey: FEED, isSigner: false, isWritable: true }], data: d }); };
async function touch(factor?: { num: bigint; den: bigint }): Promise<void> {
  const now = BigInt((await conn.getBlockTime(await conn.getSlot("confirmed"))) ?? Math.floor(Date.now() / 1000)), t = Buffer.alloc(16); t.writeBigInt64LE(now + 20n, 0); t.writeBigInt64LE(now + 19n, 8);
  const ixs = [poke(93, t)];
  if (factor) { const raw = Buffer.from((await conn.getAccountInfo(FEED))!.data).readBigInt64LE(73), p = Buffer.alloc(8); p.writeBigInt64LE((raw * factor.num) / factor.den, 0); ixs.push(poke(73, p)); }
  const tx = new Transaction().add(...ixs); tx.feePayer = clerk.publicKey; tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash; tx.sign(clerk);
  await conn.confirmTransaction(await conn.sendRawTransaction(tx.serialize()), "confirmed");
}
await touch(); const keepFresh = setInterval(() => { touch().catch(() => undefined); }, 15_000);
const auth = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync("/tmp/probe/r/auth.json", "utf8"))));
const rent = (n: number) => conn.getMinimumBalanceForRentExemption(n);
const data = async (k: PublicKey) => { const a = await conn.getAccountInfo(k); return a ? new Uint8Array(a.data) : null; };
const fresh = async (payer: Keypair, key: PublicKey, space: number, owner: PublicKey) => SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: key, space, lamports: await rent(space), programId: owner });

async function run(name: "A" | "B" | "C", o: { startAt: number; delay: bigint; lev: 10 | 20 }): Promise<void> {
  RUN = name; console.log(`\n===== run ${name}: market starts at ${o.startAt} × feed, withdrawal wait ${o.delay} slots, ${o.lev}x =====`);
  const op = Keypair.generate(), trader = Keypair.generate(), keeper = Keypair.generate(), stranger = Keypair.generate(), lps = [Keypair.generate(), Keypair.generate(), Keypair.generate()] as const;
  for (const k of [op, trader, keeper, stranger, ...lps]) await conn.confirmTransaction(await conn.requestAirdrop(k.publicKey, 3 * LAMPORTS_PER_SOL));
  const holder = new Map<string, PublicKey>();
  for (const [who, n] of [[op, 300], [trader, 200], [keeper, 5], [stranger, 1], [lps[0], 600], [lps[1], 300], [lps[2], 100]] as const) { const at = await createAssociatedTokenAccountIdempotent(conn, op, COIN, who.publicKey); holder.set(who.publicKey.toBase58(), at); await mintTo(conn, op, COIN, at, auth, BigInt(n) * 1_000_000n); }
  const held = async (k: Keypair) => BigInt((await conn.getTokenAccountBalance(holder.get(k.publicKey.toBase58())!)).value.amount);
  let price = R.percReadFeed((await data(FEED))!)!.price;
  const dex = Keypair.generate(), market = Keypair.generate(), cfg = Keypair.generate(), rules = Keypair.generate(), vault = Keypair.generate(), pool = Keypair.generate();
  const brief = { name: "Solana", symbol: "SOL", price: Math.round(Number(price) * o.startAt) / 1e6, leverage: o.lev, feeBps: 10 as const }, SIZE = 1_000n * 1_000_000n, parts = percPoolParts(SIZE);
  // The market itself is PERC's ordinary launch; only the pool differs: no launcher deposit, a vault instead.
  const L = await T.percTradableLaunch(brief, feed, { payer: op.publicKey, dex: dex.publicKey, market: market.publicKey, cfg: cfg.publicKey, rules: rules.publicKey }, { dex: await rent(PERC_DEX_SIZE), market: await rent(PERC_MARKET_SIZE), cfg: await rent(R.PERC_ADAPTER_CFG_SIZE), account: await rent(R.PERC_PORTFOLIO_SIZE), rules: await rent(R.PERC_AMM_CTX_SIZE) }, SIZE);
  await send("exchange + market", L.market, [op, dex, market]);
  const v = { dex: dex.publicKey, wallet: op.publicKey };
  await send("price link, bad-debt buffer 100, insurance 100 from the launcher", [await fresh(op, cfg.publicKey, R.PERC_ADAPTER_CFG_SIZE, new PublicKey(R.PERC_ADAPTER)), T.percInitPriceLink({ cfg: cfg.publicKey, payer: op.publicKey, market: market.publicKey, feed }), T.percFundBuffer(v, market.publicKey, parts.buffer), T.percFundInsurance(v, market.publicKey, parts.insurance)], [op, cfg]);
  const [authority] = V.percVaultAuthority(PV, vault.publicKey);
  const feeAccount = await createAssociatedTokenAccountIdempotent(conn, op, COIN, authority, undefined, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID, true);
  const terms: V.PercVaultTerms = { lockupSlots: 0n, depositCap: 0n, minDeposit: u(10), withdrawDelaySlots: o.delay, markets: [1n] };
  await send("vault: terms fixed, pool account owned by the vault's own address", [await fresh(op, vault.publicKey, VAULT_SIZE, PV), await fresh(op, pool.publicKey, R.PERC_PORTFOLIO_SIZE, ENGINE), V.percVaultInit(PV, { vault: vault.publicKey, payer: op.publicKey, dex: dex.publicKey, pool: pool.publicKey, feeAccount, terms })], [op, vault, pool]);
  const m0 = R.percReadMarket((await data(market.publicKey))!)!, caps = R.percPoolCaps(m0.mark, m0.imBps, SIZE);
  await send("pool rules bound to the vault, once", [await fresh(op, rules.publicKey, R.PERC_AMM_CTX_SIZE, MATCHER), T.percInitPoolRules({ rules: rules.publicKey, pool: pool.publicKey, market: market.publicKey, marketId: 1n, cfg: cfg.publicKey, feed, ...caps }), V.percVaultBindRules(PV, { vault: vault.publicKey, payer: op.publicKey, pool: pool.publicKey, rules: rules.publicKey })], [op, rules, vault]);
  await refused("binding the rules a second time", 102, [V.percVaultBindRules(PV, { vault: vault.publicKey, payer: op.publicKey, pool: pool.publicKey, rules: rules.publicKey })], [op, vault]);
  const K = { dex: dex.publicKey, market: market.publicKey, cfg: cfg.publicKey, rules: rules.publicKey, pool: pool.publicKey, feed: FEED };
  const pf = async () => R.percReadPortfolio((await data(pool.publicKey))!)!, mk = async () => R.percReadMarket((await data(market.publicKey))!)!, vs = async () => V.percReadVault((await data(vault.publicKey))!)!;
  const value = async () => { const p = await pf(); return p.capital + p.lockedMargin; };
  check("the pool account's owner is the vault's address, not a wallet", (await pf()).owner === authority.toBase58() && (await pf()).matcher === rules.publicKey.toBase58() && (await vs()).pool === pool.publicKey.toBase58());
  const acct = await T.percAccountOf(trader.publicKey, dex.publicKey), me = async () => R.percReadPortfolio((await data(acct))!)!;
  const receipts = lps.map(() => Keypair.generate()), rc = async (i: number) => V.percReadVaultReceipt(await data(receipts[i]!.publicKey));
  const common = (i: number) => ({ vault: vault.publicKey, receipt: receipts[i]!.publicKey, dex: dex.publicKey, pool: pool.publicKey, coin: COIN });
  /** With a position open, the vault wants its price and both sides settled in the same slot, and the market, rules and feed alongside. */
  const live = async (): Promise<{ before: TransactionInstruction[]; open: V.PercVaultOpen; markets: PublicKey[] }> => {
    if ((await pf()).legs.length === 0) return { before: [], open: null, markets: [] };
    const t = await me();
    return { before: [T.percUpdatePrice(K), ...(t.legs.length ? [T.percRefresh({ dex: K.dex, market: K.market, account: acct })] : []), T.percRefresh({ dex: K.dex, market: K.market, account: K.pool })], open: { markets: [K.market], rules: K.rules, feeds: [FEED] }, markets: [K.market] };
  };
  const depositIxs = async (i: number, units: bigint) => { const first = (await rc(i)) === null, l = await live(); return { ixs: [...l.before, ...(first ? [await fresh(lps[i]!, receipts[i]!.publicKey, V.PERC_VAULT_RECEIPT_SIZE, PV)] : []), V.percVaultDeposit(PV, { ...common(i), depositor: lps[i]!.publicKey, from: holder.get(lps[i]!.publicKey.toBase58())!, units, firstForReceipt: first, open: l.open })], signers: first ? [lps[i]!, receipts[i]!] : [lps[i]!] }; };
  const deposit = async (label: string, i: number, units: bigint) => {
    const s = await vs(), val = await value(), expect = V.percVaultSharesFor(units, s.totalShares, val), d = await depositIxs(i, units);
    if (!(await send(label, d.ixs, d.signers))) return;
    const got = (await rc(i))!.shares;
    check(`  shares minted as the rule says`, got === expect, `${got} shares for ${money(units)} at ${money(val)} behind ${s.totalShares} shares`);
  };
  const withdrawIxs = async (i: number, shares: bigint) => { const l = await live(); return [...l.before, V.percVaultWithdraw(PV, { ...common(i), owner: lps[i]!.publicKey, to: holder.get(lps[i]!.publicKey.toBase58())!, shares, open: l.open })]; };
  const requestIxs = async (i: number, shares: bigint) => { const l = await live(); return [...l.before, V.percVaultRequest(PV, { vault: vault.publicKey, receipt: receipts[i]!.publicKey, owner: lps[i]!.publicKey, pool: pool.publicKey, shares, markets: l.markets })]; };
  const order = async (label: string, long: boolean, qty: bigint, updatePrice: boolean) => { const s = await me(), p = await pf(); return send(label, T.percOrderInstructions(K, { trader: trader.publicKey, account: acct, long, qty, worstPrice: R.percWorstPrice((await mk()).mark, long, 100), updatePrice, traderOpen: s.legs.length > 0, poolOpen: p.legs.length > 0 }), [trader]); };
  const walk = async () => { let steps = 0; for (; steps < 120 && (await mk()).mark !== price; steps++) { await attempt([T.percUpdatePrice(K)], [op]); await new Promise((x) => setTimeout(x, 450)); } check(`the market price reached the feed in ${steps} updates`, (await mk()).mark === price, R.percPrice((await mk()).mark)); };
  const paidIn: bigint[] = [0n, 0n, 0n], start = await Promise.all(lps.map(held));

  await refused("a first deposit under the vault's minimum", 103, (await depositIxs(0, u(5))).ixs, [lps[0]!, receipts[0]!]);
  await deposit("depositor 1 puts in 600", 0, u(600)); paidIn[0] += u(600);
  await deposit("depositor 2 puts in 300", 1, u(300)); paidIn[1] += u(300);
  check("the first deposit left 1,000 shares locked for good", (await vs()).totalShares === u(900) && (await rc(0))!.shares === u(600) - V.PERC_VAULT_DEAD_SHARES, `${(await vs()).totalShares} shares, ${money(await value())} in the pool`);
  await refused("a stranger withdrawing with depositor 1's receipt", 111, [V.percVaultWithdraw(PV, { ...common(0), owner: stranger.publicKey, to: holder.get(stranger.publicKey.toBase58())!, shares: u(1), open: null })], [stranger]);

  const size = 500_000n, first = (await mk()).mark, notional = (size * first) / 1_000_000n;
  if (name === "A") {
    await send("runner deposits 3", await T.percDepositInstructions(K, { wallet: keeper.publicKey, units: 3_000_000n, accountRent: await rent(R.PERC_PORTFOLIO_SIZE) }), [keeper]);
    await send("trader deposits just enough for 0.5 SOL at full leverage", await T.percDepositInstructions(K, { wallet: trader.publicKey, units: notional / BigInt(o.lev) + (notional * 32n) / 10_000n, accountRent: await rent(R.PERC_PORTFOLIO_SIZE) }), [trader]);
    await order(`trader long 0.5 SOL against the vault at ${R.percPrice(first)} (feed ${R.percPrice(price)})`, true, size, false);
    check("the vault's pool took the other side", (await pf()).legs[0]?.long === false && (await pf()).legs[0]?.size === size);
    { const d = await depositIxs(2, u(100)); await refused("a deposit while the market price is still off the feed price", 509, d.ixs, d.signers); }
    await walk();
    const before = await value(), moves: (KeeperMove & { status?: string })[] = [];
    const pass = await percKeeperPass({ rpc, signer: keeper, real: true, enabled: async () => true, markets: [{ market: K.market.toBase58(), dex: K.dex.toBase58(), cfg: K.cfg.toBase58(), rules: K.rules.toBase58(), pool: K.pool.toBase58(), feed: FEED.toBase58() }], save: async (m: KeeperMove) => { moves.push(m); return true; }, settle: async (signature: string, status: string) => { moves.find((m) => m.signature === signature)!.status = status; } });
    check("the trader fell under the margin and PERC's runner closed the position against the vault", pass.sent.length === 1 && moves[0]?.status === "confirmed" && (await me()).legs.length === 0, pass.sent[0]?.kind ?? pass.stopped ?? "nothing sent");
    if ((await pf()).legs.length) await send("settle the pool's side", [T.percUpdatePrice(K), T.percRefresh({ dex: K.dex, market: K.market, account: K.pool })], [op]);
    const after = await value();
    check("the vault is flat and worth more than was deposited", (await pf()).legs.length === 0 && after > u(900), `${money(u(900))} → ${money(after)} (before settling ${money(before)})`);
    await deposit("depositor 3 puts in 100 at the higher value", 2, u(100)); paidIn[2] += u(100);
    check("  and got fewer shares than coins", (await rc(2))!.shares < u(100), `${(await rc(2))!.shares} shares`);
    const s0 = (await rc(0))!.shares;
    await refused("withdrawing without asking first", 512, await withdrawIxs(0, s0), [lps[0]!]);
    await send("depositor 1 asks to withdraw everything", await requestIxs(0, s0), [lps[0]!]);
    await refused("asking twice", 515, await requestIxs(0, s0), [lps[0]!]);
    await refused("withdrawing before the wait is over", 514, await withdrawIxs(0, s0), [lps[0]!]);
    await send("depositor 2 asks to withdraw everything", await requestIxs(1, (await rc(1))!.shares), [lps[1]!]);
    const unlock = (await rc(1))!.unlockSlot; while (BigInt(await conn.getSlot("confirmed")) < unlock + 1n) await new Promise((x) => setTimeout(x, 500));
    const val = await value(), tot = (await vs()).totalShares, live0 = V.percVaultCoinsFor(s0, tot, val), cap0 = (await rc(0))!.capPayout, due0 = live0 < cap0 ? live0 : cap0, b0 = await held(lps[0]!);
    await send("depositor 1 withdraws after the wait", await withdrawIxs(0, s0), [lps[0]!]);
    check("  paid exactly their share, and more than they put in", (await held(lps[0]!)) - b0 === due0 && due0 > paidIn[0]! - V.PERC_VAULT_DEAD_SHARES, `${money((await held(lps[0]!)) - b0)} for 600 deposited`);
    check("  their emptied receipt is closed", (await rc(0)) === null);
    const r1 = (await rc(1))!, s1 = r1.shares, live1 = V.percVaultCoinsFor(s1, (await vs()).totalShares, await value()), due1 = live1 < r1.capPayout ? live1 : r1.capPayout, b1 = await held(lps[1]!), bs = await held(stranger);
    await send("a stranger pays out depositor 2's matured withdrawal", [V.percVaultSettle(PV, { ...common(1), owner: lps[1]!.publicKey, to: holder.get(lps[1]!.publicKey.toBase58())!, open: null })], [stranger]);
    check("  the coins went to depositor 2, none to the stranger: the lower of the value when asked and now", (await held(lps[1]!)) - b1 === due1 && (await held(stranger)) === bs, `${money((await held(lps[1]!)) - b1)} for 300 deposited (when asked ${money(r1.capPayout)}, now ${money(live1)})`);
    const s2 = (await rc(2))!.shares;
    await send("depositor 3 asks to withdraw everything", await requestIxs(2, s2), [lps[2]!]);
    const unlock2 = (await rc(2))!.unlockSlot; while (BigInt(await conn.getSlot("confirmed")) < unlock2 + 1n) await new Promise((x) => setTimeout(x, 500));
    const b2 = await held(lps[2]!); await send("depositor 3 withdraws after the wait", await withdrawIxs(2, s2), [lps[2]!]);
    check("  depositor 3 came after the gain and got back their deposit to within rounding, none of the gain", (await held(lps[2]!)) - b2 <= u(100) + 3n && (await held(lps[2]!)) - b2 >= u(100) - 10n, money((await held(lps[2]!)) - b2));
  } else if (name === "C") {
    // The patched vault's fix for upstream #378 and #367. Before it, somebody could ask for a large withdrawal and for
    // one share, pause the pool, take the large request back, and leave the one share holding the pool shut for a
    // whole waiting period.
    const pause = () => V.percVaultPausePool(PV, { vault: vault.publicKey, pool: pool.publicKey, rules: rules.publicKey }), reopen = () => V.percVaultReopenPool(PV, { vault: vault.publicKey, pool: pool.publicKey, rules: rules.publicKey });
    await deposit("depositor 3 puts in 100", 2, u(100)); paidIn[2] += u(100);
    await send("trader deposits 60", await T.percDepositInstructions(K, { wallet: trader.publicKey, units: u(60), accountRent: await rent(R.PERC_PORTFOLIO_SIZE) }), [trader]);
    await order(`trader long 0.5 SOL against the vault at ${R.percPrice(first)}`, true, size, true);
    check("capital is backing a position", (await pf()).lockedMargin > 0n, `${money((await pf()).lockedMargin)} locked`);
    await refused("pausing the pool with no withdrawal waiting", 512, [pause()], [stranger]);
    await send("depositor 1 asks to withdraw everything", await requestIxs(0, (await rc(0))!.shares), [lps[0]!]);
    await send("depositor 2 asks to withdraw everything", await requestIxs(1, (await rc(1))!.shares), [lps[1]!]);
    await refused("pausing while the vault's free capital still covers what is waiting", 517, [pause()], [stranger]);
    await send("depositor 3 asks to withdraw everything", await requestIxs(2, (await rc(2))!.shares), [lps[2]!]);
    await send("a stranger pauses the pool: what is waiting is worth more than the vault's free capital", [pause()], [stranger]);
    const armed = (await vs()).armedShares;
    check("the vault remembers the shares that were waiting when the pool was paused", armed !== null && armed === (await vs()).pendingShares && armed > 0n, `${armed} shares`);
    await refused("pausing a second time", 515, [pause()], [stranger]);
    // The fix: the large request cannot be taken back while other waiting shares remain, so it cannot leave a small one holding the pool shut.
    await refused("depositor 1 takes the large request back while the others still wait", 515, [V.percVaultCancel(PV, { vault: vault.publicKey, receipt: receipts[0]!.publicKey, owner: lps[0]!.publicKey })], [lps[0]!]);
    await refused("reopening the pool while those withdrawals wait", 515, [reopen()], [stranger]);
    { const d = await depositIxs(2, u(1)); await refused("a top-up onto a receipt with a waiting withdrawal", 515, d.ixs, d.signers); }
    await order("trader sells 0.5 SOL: closes against the paused pool", false, size, true);
    if ((await pf()).legs.length) await send("settle the pool's side", [T.percUpdatePrice(K), T.percRefresh({ dex: K.dex, market: K.market, account: K.pool })], [op]);
    if ((await me()).flatLegs.length) await send("settle the trader's side", [T.percRefresh({ dex: K.dex, market: K.market, account: acct })], [op]);
    const unlock = (await rc(2))!.unlockSlot; while (BigInt(await conn.getSlot("confirmed")) < unlock + 1n) await new Promise((x) => setTimeout(x, 500));
    for (const i of [0, 1, 2]) { const l = await live(), b = await held(lps[i]!);
      await send(`a stranger pays out depositor ${i + 1}'s matured withdrawal`, [...l.before, V.percVaultSettle(PV, { ...common(i), owner: lps[i]!.publicKey, to: holder.get(lps[i]!.publicKey.toBase58())!, open: l.open })], [stranger]);
      check("  paid to the depositor", (await held(lps[i]!)) > b, money((await held(lps[i]!)) - b)); }
    check("nothing that was waiting at the pause is left", (await vs()).armedShares === 0n, `${(await vs()).armedShares}`);
    await send("anyone reopens the pool", [reopen()], [stranger]);
  } else {
    await send("trader deposits 60", await T.percDepositInstructions(K, { wallet: trader.publicKey, units: u(60), accountRent: await rent(R.PERC_PORTFOLIO_SIZE) }), [trader]);
    await order(`trader long 0.5 SOL against the vault at ${R.percPrice(first)}`, true, size, true);
    check("the vault's pool took the other side", (await pf()).legs[0]?.long === false && (await pf()).legs[0]?.size === size);
    const flat = await value();
    await touch({ num: 103n, den: 100n }); price = R.percReadFeed((await data(FEED))!)!.price;
    console.log(`     the feed price rises 3% to ${R.percPrice(price)}`);
    { const d = await depositIxs(2, u(100)); await refused("a deposit while the market price is still catching up with the feed", 509, d.ixs, d.signers); }
    await walk();
    await send("settle both sides at the new price", [T.percUpdatePrice(K), T.percRefresh({ dex: K.dex, market: K.market, account: K.pool }), T.percRefresh({ dex: K.dex, market: K.market, account: acct })], [op]);
    const open = await value();
    check("capital is backing a position and the vault is worth less", (await pf()).lockedMargin > 0n && open < flat, `${money(flat)} → ${money(open)}, ${money((await pf()).lockedMargin)} locked`);
    { const half = (await rc(1))!.shares / 2n, due = V.percVaultCoinsFor(half, (await vs()).totalShares, open), b = await held(lps[1]!);
      await send("depositor 2 withdraws half while the position is open", await withdrawIxs(1, half), [lps[1]!]);
      const got = (await held(lps[1]!)) - b;
      check("  paid at the lower value, from free capital", got < u(150) && got >= due - 2n && got <= due + 2n, `${money(got)} for 150 deposited`); }
    await deposit("depositor 3 puts in 100 while the position is open, at the feed price", 2, u(100)); paidIn[2] += u(100);
    check("  and got more shares than coins, because the vault is worth less", (await rc(2))!.shares > u(100), `${(await rc(2))!.shares} shares`);
    await order("trader sells 0.5 SOL: closes in profit", false, size, true);
    if ((await pf()).legs.length) await send("settle the pool's side", [T.percUpdatePrice(K), T.percRefresh({ dex: K.dex, market: K.market, account: K.pool })], [op]);
    if ((await me()).flatLegs.length) await send("settle the trader's side", [T.percRefresh({ dex: K.dex, market: K.market, account: acct })], [op]);
    const t = await me();
    check("the trader won and the vault paid for it", t.legs.length === 0 && t.capital > u(60) && (await pf()).legs.length === 0, `trader ${money(u(60))} → ${money(t.capital)}`);
    for (const i of [0, 1, 2]) { const sh = (await rc(i))!.shares, due = V.percVaultCoinsFor(sh, (await vs()).totalShares, await value()), b = await held(lps[i]!);
      await send(`depositor ${i + 1} withdraws everything`, await withdrawIxs(i, sh), [lps[i]!]);
      check("  paid exactly their share", (await held(lps[i]!)) - b === due, money(due)); }
    await touch({ num: 100n, den: 103n });
  }
  const end = await Promise.all(lps.map(held)), net = end.map((e, i) => e - start[i]!), s = await vs(), left = await value();
  console.log(`     depositors' result: ${net.map((n, i) => `${i + 1}: ${n >= 0n ? "+" : ""}${money(n)}`).join(" · ")} · left in the vault ${money(left)} behind ${s.totalShares} locked shares`);
  check("every receipt is closed and only the locked shares remain", (await rc(0)) === null && (await rc(1)) === null && (await rc(2)) === null && s.totalShares >= V.PERC_VAULT_DEAD_SHARES && s.pendingShares === 0n, `${s.totalShares} shares`);
  check("nobody took more than the vault held: what is left is not negative and is dust", left >= 0n && left < u(1), money(left));
  if (name === "C") check("nobody lost more than rounding and the trader's round trip", net.every((n) => n > -u(1)), net.map((n) => money(n)).join(" · "));
  else if (name === "A") check("the first two depositors share the gain in proportion", net[0]! > 0n && net[1]! > 0n && net[0]! * 300n - net[1]! * 600n < 600n * 1_000_000n / 100n && net[1]! * 600n - net[0]! * 300n < 600n * 1_000_000n / 100n, `${money(net[0]!)} and ${money(net[1]!)}`);
  else {
    check("the two depositors who were in before the loss carry it, the larger one more", net[0]! < 0n && net[1]! < 0n && net[0]! < net[1]!, `${money(net[0]!)} and ${money(net[1]!)}`);
    check("depositor 3 came after the loss and carries none of it", net[2]! > -u(0.05) && net[2]! < u(0.5), money(net[2]!));
  }
  const fee = BigInt((await conn.getTokenAccountBalance(feeAccount)).value.amount);
  check("the vault's own token account holds nothing", fee === 0n);
}
const only = process.env["PERC_VAULT_RUN"];
if (!only || only === "A") await run("A", { startAt: 1.024, delay: 20n, lev: 20 });
if (!only || only === "B") await run("B", { startAt: 1, delay: 0n, lev: 10 });
if (PATCHED && (!only || only === "C")) await run("C", { startAt: 1, delay: 40n, lev: 10 });
clearInterval(keepFresh);
const out = process.argv[2]; if (out) writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), vaultProgramSha256: process.env["PERC_VAULT_SHA"] ?? null, ok, steps: results }, null, 1));
console.log(ok ? "\nALL OK" : "\nSOMETHING FAILED");
process.exit(ok ? 0 : 1);
