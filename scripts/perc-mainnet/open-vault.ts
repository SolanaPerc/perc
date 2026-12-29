// Opens PERC's first shared vault on Solana mainnet with the engine author's patched vault program
// (`PERC_VAULT_PATCHED.program`): a SOL market whose pool belongs to the vault's own address instead of a wallet, the
// project's first deposit, the market's listing, then a test depositor who deposits, trades once against the vault's
// pool, and withdraws. Every transaction is rehearsed on Solana before it is sent; a recorded step is not sent again.
// Real money, the owner's word of 28 Dec 2026 23:57 UTC. The site has no deposit screen: this vault is not offered.
// Usage: bun scripts/perc-mainnet/open-vault.ts [state file]
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, VersionedTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import * as T from "../../src/lib/perp-trade-tx";
import * as R from "../../src/lib/perp-trade";
import * as V from "../../src/lib/perc-vault-tx";
import { PERC_PROGRAM, PERC_DEX_SIZE, PERC_MARKET_SIZE } from "../../src/lib/perp-launch";
import { PERC_MAINNET_USDC } from "../../src/lib/perc-mainnet";
import { PERC_SOL_MINT, PERC_SWAP_API, PERC_SWAP_SLIPPAGE_BPS, percPoolParts, percSwapRead, type PercSwapQuote } from "../../src/lib/perp-network";
import { confirmPercMarket, confirmPercVaultPool } from "../../src/lib/perp-markets.server";

const file = process.argv[2] ?? "/tmp/perc-vault-open/state.json", seed = process.env["PERC_MAINNET_SEED"], raw = process.env["HELIUS_API_KEY"]?.trim();
if (!seed || !raw) throw new Error("PERC_MAINNET_SEED and HELIUS_API_KEY must be set.");
const derived = async (tag: string) => Keypair.fromSeed(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${tag}:${seed}`))));
const conn = new Connection(`https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(raw.match(/api-key=([^&\s]+)/)?.[1] ?? raw)}`, "confirmed");
if ((await conn.getGenesisHash()) !== "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d") throw new Error("This script is for mainnet.");
const op = await derived("perc-mainnet-deployer-v1"), trader = await derived("perc-mainnet-test-trader-v2");
const COIN = new PublicKey(PERC_MAINNET_USDC), PV = new PublicKey(V.PERC_VAULT_PATCHED.program), ENGINE = new PublicKey(PERC_PROGRAM), MATCHER = new PublicKey(R.PERC_MATCHER);
// A vault sized for ten USDC: the launcher puts one USDC each into the bad-debt buffer and insurance, deposits are capped at ten.
const SIZE = 10_000_000n, MIN_MARGIN = 10_000n, FIRST = 2_000_000n, TEST_DEPOSIT = 1_000_000n, TEST_MARGIN = 300_000n, parts = percPoolParts(SIZE, SIZE);
const TERMS: V.PercVaultTerms = { lockupSlots: 0n, depositCap: SIZE, minDeposit: 1_000_000n, withdrawDelaySlots: 0n, markets: [1n] };
const SWAP_LAMPORTS = 100_000_000n;
type State = { keys: Record<string, number[]>; done: Record<string, string> };
const state: State = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { keys: {}, done: {} };
const save = () => writeFileSync(file, JSON.stringify(state), { mode: 0o600 });
const key = (n: string) => { if (!state.keys[n]) { state.keys[n] = [...Keypair.generate().secretKey]; save(); } return Keypair.fromSecretKey(Uint8Array.from(state.keys[n]!)); };
const ata = (who: PublicKey, off = false) => getAssociatedTokenAddressSync(COIN, who, off);
const held = async (who: PublicKey) => BigInt((await conn.getTokenAccountBalance(ata(who)).catch(() => null))?.value.amount ?? "0");
const bytes = async (k: PublicKey) => { const a = await conn.getAccountInfo(k); return a ? new Uint8Array(a.data) : null; };
const rent = (n: number) => conn.getMinimumBalanceForRentExemption(n);
const fresh = async (payer: PublicKey, k: PublicKey, space: number, owner: PublicKey) => SystemProgram.createAccount({ fromPubkey: payer, newAccountPubkey: k, space, lamports: await rent(space), programId: owner });
async function settle(sig: string, last: number): Promise<void> {
  for (;;) { const s = (await conn.getSignatureStatuses([sig])).value[0]; if (s?.err) throw new Error(`failed on chain: ${JSON.stringify(s.err)}`); if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized")) return;
    if ((await conn.getBlockHeight("confirmed")) > last) throw new Error("expired without landing"); await new Promise((r) => setTimeout(r, 1200)); }
}
async function step(name: string, build: () => Promise<{ ixs: TransactionInstruction[]; signers: Keypair[] }>): Promise<string> {
  if (state.done[name]) { console.log(`done ${name}`); return state.done[name]!; }
  let last = "";
  for (let i = 0; i < 3; i++) {
    const { ixs, signers } = await build(), latest = await conn.getLatestBlockhash("confirmed"), tx = new Transaction().add(...ixs);
    tx.feePayer = signers[0]!.publicKey; tx.recentBlockhash = latest.blockhash; tx.sign(...signers);
    const sim = await conn.simulateTransaction(tx);
    if (sim.value.err) { const text = JSON.stringify(sim.value.err) + (sim.value.logs ?? []).join(" "), code = R.percRefusalCode(text); last = `${code ? `${code} ${R.percRefusal(code)} ` : ""}${text.slice(0, 700)}`; await new Promise((r) => setTimeout(r, 2500)); continue; }
    const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true });
    await settle(sig, latest.lastValidBlockHeight); state.done[name] = sig; save(); console.log(`ok   ${name} ${sig}`); return sig;
  }
  throw new Error(`${name}: rehearsal refused ${last}`);
}
console.log(`launcher ${op.publicKey.toBase58()} ${(await conn.getBalance(op.publicKey)) / 1e9} SOL ${R.percMoney(await held(op.publicKey))} USDC · test depositor ${trader.publicKey.toBase58()}`);
const feed = R.percFeed("SOL")!, FEED = new PublicKey(feed.feed), price = R.percReadFeed((await bytes(FEED))!)!;
if (Date.now() / 1000 - price.publishedAt > 90) throw new Error("SOL's price feed is not fresh right now.");

// 1. USDC for the buffer, insurance, first deposit and the test depositor.
const need = parts.buffer + parts.insurance + FIRST + TEST_DEPOSIT + TEST_MARGIN + 100_000n;
if (!state.done["swap"] && !state.done["vault first deposit"] && (await held(op.publicKey)) < need) {
  const quote = (await (await fetch(`${PERC_SWAP_API}/quote?inputMint=${PERC_SOL_MINT}&outputMint=${PERC_MAINNET_USDC}&amount=${SWAP_LAMPORTS}&slippageBps=${PERC_SWAP_SLIPPAGE_BPS}`)).json()) as PercSwapQuote, q = percSwapRead(quote, SWAP_LAMPORTS, PERC_MAINNET_USDC);
  if (!q.ok) throw new Error(q.error);
  if (q.atLeast + (await held(op.publicKey)) < need) throw new Error(`the swap would leave ${R.percMoney(q.atLeast + (await held(op.publicKey)))} USDC, short of ${R.percMoney(need)}`);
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

// 2. The market: PERC's ordinary launch, except that no launcher pool is funded.
const dex = key("dex"), market = key("market"), cfg = key("cfg"), rules = key("rules"), vault = key("vault"), pool = key("pool"), receipt = key("receipt"), receipt2 = key("receipt2");
const brief = { name: "Solana shared vault", symbol: "SOL", price: Number(price.price) / 1e6, leverage: 10 as const, feeBps: 10 as const };
const L = await T.percTradableLaunch(brief, feed, { payer: op.publicKey, dex: dex.publicKey, market: market.publicKey, cfg: cfg.publicKey, rules: rules.publicKey }, { dex: await rent(PERC_DEX_SIZE), market: await rent(PERC_MARKET_SIZE), cfg: await rent(R.PERC_ADAPTER_CFG_SIZE), account: await rent(R.PERC_PORTFOLIO_SIZE), rules: await rent(R.PERC_AMM_CTX_SIZE) }, SIZE, undefined, undefined, { minMargin: MIN_MARGIN });
const launchSig = await step("exchange + market", async () => ({ ixs: L.market, signers: [op, dex, market] }));
const v = { dex: dex.publicKey, wallet: op.publicKey };
await step("price link, buffer and insurance from the launcher", async () => ({ signers: [op, cfg], ixs: [await fresh(op.publicKey, cfg.publicKey, R.PERC_ADAPTER_CFG_SIZE, new PublicKey(R.PERC_ADAPTER)), T.percInitPriceLink({ cfg: cfg.publicKey, payer: op.publicKey, market: market.publicKey, feed }), T.percFundBuffer(v, market.publicKey, parts.buffer), T.percFundInsurance(v, market.publicKey, parts.insurance)] }));
const [authority] = V.percVaultAuthority(PV, vault.publicKey), feeAccount = ata(authority, true);
await step("vault fee account", async () => ({ signers: [op], ixs: [createAssociatedTokenAccountIdempotentInstruction(op.publicKey, feeAccount, authority, COIN)] }));
await step("vault: terms fixed, pool owned by the vault's own address", async () => ({ signers: [op, vault, pool], ixs: [await fresh(op.publicKey, vault.publicKey, V.PERC_VAULT_PATCHED.size, PV), await fresh(op.publicKey, pool.publicKey, R.PERC_PORTFOLIO_SIZE, ENGINE), V.percVaultInit(PV, { vault: vault.publicKey, payer: op.publicKey, dex: dex.publicKey, pool: pool.publicKey, feeAccount, terms: TERMS })] }));
await step("pool rules bound to the vault", async () => { const m0 = R.percReadMarket((await bytes(market.publicKey))!)!, caps = R.percPoolCaps(m0.mark, m0.imBps, SIZE);
  return { signers: [op, rules, vault], ixs: [await fresh(op.publicKey, rules.publicKey, R.PERC_AMM_CTX_SIZE, MATCHER), T.percInitPoolRules({ rules: rules.publicKey, pool: pool.publicKey, market: market.publicKey, marketId: 1n, cfg: cfg.publicKey, feed, ...caps }), V.percVaultBindRules(PV, { vault: vault.publicKey, payer: op.publicKey, pool: pool.publicKey, rules: rules.publicKey })] }; });
const K: T.PercMarketKeys = { dex: dex.publicKey, market: market.publicKey, cfg: cfg.publicKey, rules: rules.publicKey, pool: pool.publicKey, feed: FEED };
const pf = async () => R.percReadPortfolio((await bytes(pool.publicKey))!)!, vs = async () => V.percReadVault((await bytes(vault.publicKey))!)!, value = async () => { const p = await pf(); return p.capital + p.lockedMargin; };
const common = (rc: Keypair) => ({ vault: vault.publicKey, receipt: rc.publicKey, dex: dex.publicKey, pool: pool.publicKey, coin: COIN });
await step("vault first deposit", async () => ({ signers: [op, receipt], ixs: [await fresh(op.publicKey, receipt.publicKey, V.PERC_VAULT_RECEIPT_SIZE, PV), V.percVaultDeposit(PV, { ...common(receipt), depositor: op.publicKey, from: ata(op.publicKey), units: FIRST, firstForReceipt: true, open: null })] }));
{ const p = await pf(), s = await vs(); console.log(`     pool owner ${p.owner} (vault address ${authority.toBase58()}) · value ${R.percMoney(await value())} USDC · ${s.totalShares} shares · cap ${R.percMoney(s.depositCap)} · armed ${s.armedShares}`);
  if (p.owner !== authority.toBase58() || p.matcher !== rules.publicKey.toBase58() || s.pool !== pool.publicKey.toBase58()) throw new Error("the pool is not the vault's"); }
if (!state.done["listed"]) {
  const a = await confirmPercMarket(launchSig); if (!a.ok) throw new Error(`listing: ${a.error}`);
  const b = await confirmPercVaultPool(market.publicKey.toBase58(), cfg.publicKey.toBase58(), rules.publicKey.toBase58(), vault.publicKey.toBase58()); if (!b.ok) throw new Error(`pool listing: ${b.error}`);
  state.done["listed"] = market.publicKey.toBase58(); save(); console.log(`ok   listed ${state.done["listed"]}`);
}

// 3. A test depositor: in, one trade against the vault's pool, out.
const startUsdc = await held(trader.publicKey), wantUsdc = TEST_DEPOSIT + TEST_MARGIN;
if (!state.done["fund depositor"] && startUsdc < wantUsdc) await step("fund depositor", async () => ({ signers: [op], ixs: [...((await conn.getBalance(trader.publicKey)) < 6_000_000 ? [SystemProgram.transfer({ fromPubkey: op.publicKey, toPubkey: trader.publicKey, lamports: 8_000_000 })] : []), createAssociatedTokenAccountIdempotentInstruction(op.publicKey, ata(trader.publicKey), trader.publicKey, COIN), createTransferInstruction(ata(op.publicKey), ata(trader.publicKey), op.publicKey, wantUsdc - startUsdc)] }));
const begin = (await held(trader.publicKey)) + (state.done["depositor deposits 1 USDC"] && !state.done["depositor withdraws every share"] ? TEST_DEPOSIT : 0n);
await step("depositor deposits 1 USDC", async () => { const s = await vs(), expect = V.percVaultSharesFor(TEST_DEPOSIT, s.totalShares, await value()); console.log(`     shares the rule gives: ${expect}`);
  return { signers: [trader, receipt2], ixs: [await fresh(trader.publicKey, receipt2.publicKey, V.PERC_VAULT_RECEIPT_SIZE, PV), V.percVaultDeposit(PV, { ...common(receipt2), depositor: trader.publicKey, from: ata(trader.publicKey), units: TEST_DEPOSIT, minShares: expect, firstForReceipt: true, open: null })] }; });
const acct = await T.percAccountOf(trader.publicKey, dex.publicKey), me = async () => R.percReadPortfolio(await bytes(acct));
await step("trader margin in", async () => ({ signers: [trader], ixs: await T.percDepositInstructions(K, { wallet: trader.publicKey, units: TEST_MARGIN, accountRent: await rent(R.PERC_PORTFOLIO_SIZE) }) }));
const order = (name: string, long: boolean, qty: () => Promise<bigint>) => step(name, async () => { const s = await me(), p = await pf(), m = R.percReadMarket((await bytes(market.publicKey))!)!;
  return { signers: [trader], ixs: T.percOrderInstructions(K, { trader: trader.publicKey, account: acct, long, qty: await qty(), worstPrice: R.percWorstPrice(m.mark, long, 100), updatePrice: true, traderOpen: (s?.legs.length ?? 0) > 0, poolOpen: p.legs.length > 0 }) }; });
await order("open long against the vault's pool", true, async () => R.percReadPoolRules((await bytes(rules.publicKey))!)!.maxFillQty / 2n);
console.log(`     vault value with the position open: ${R.percMoney(await value())} USDC`);
await order("close long", false, async () => (await me())!.legs[0]!.size);
await step("trader margin out", async () => { const s = (await me())!; return { signers: [trader], ixs: T.percWithdrawInstructions(K, { wallet: trader.publicKey, account: acct, units: s.capital, updatePrice: true, open: false, unpaid: s.flatLegs.length > 0 }) }; });
await step("depositor withdraws every share", async () => { const rc = V.percReadVaultReceipt(await bytes(receipt2.publicKey))!, s = await vs(), due = V.percVaultCoinsFor(rc.shares, s.totalShares, await value()); console.log(`     ${rc.shares} shares are worth ${R.percMoney(due)} USDC`);
  return { signers: [trader], ixs: [V.percVaultWithdraw(PV, { ...common(receipt2), owner: trader.publicKey, to: ata(trader.publicKey), shares: rc.shares, open: null })] }; });
const end = await held(trader.publicKey), s = await vs();
console.log(`test depositor: ${R.percMoney(begin)} -> ${R.percMoney(end)} USDC (change ${R.percMoney(end - begin)}); vault now holds ${R.percMoney(await value())} USDC behind ${s.totalShares} shares`);
writeFileSync(new URL("./vault-receipts.json", import.meta.url), JSON.stringify({ at: new Date().toISOString(), network: "Solana mainnet", program: V.PERC_VAULT_PATCHED.program, vault: vault.publicKey.toBase58(), vaultAddress: authority.toBase58(), market: market.publicKey.toBase58(), dex: dex.publicKey.toBase58(), cfg: cfg.publicKey.toBase58(), rules: rules.publicKey.toBase58(), pool: pool.publicKey.toBase58(), firstReceipt: receipt.publicKey.toBase58(),
  terms: { lockupSlots: "0", depositCapUsdc: R.percMoney(SIZE), minDepositUsdc: "1.00", withdrawDelaySlots: "0" }, launcher: op.publicKey.toBase58(), testDepositor: trader.publicKey.toBase58(), testDepositorChangeUsdc: R.percMoney(end - begin), vaultValueUsdc: R.percMoney(await value()), totalShares: s.totalShares.toString(), receipts: state.done }, null, 1) + "\n");
console.log("ALL DONE");
