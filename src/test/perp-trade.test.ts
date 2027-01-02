// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import fixture from "./fixtures/perp-trade-accounts.json";
import { PERC_PROGRAM, percParams, type PercBrief } from "@/lib/perp-launch";
import { PERC_ADAPTER, PERC_AMM, PERC_FEED_AGE, PERC_FEED_CONF_BPS, PERC_GRANT, PERC_MATCHER, PERC_MOST_FEE_BPS, PERC_POOL, PERC_TEST_COIN, percFeed, percLiquidationPrice, percMarginFor, percMoney, percOrder, percOrderProblem, percParse, percPoolCaps, percPoolProblem, percPrice, percReadFeed, percReadMarket, percReadPoolRules, percReadPortfolio, percReadPriceLink, percRefusalCode, percWorstPrice } from "@/lib/perp-trade";
import { percAccountOf, percBindPool, percDeposit, percDepositInstructions, percFundBuffer, percFundInsurance, percInitAccount, percInitPoolRules, percInitPriceLink, percLiquidate, percOrderInstructions, percTakeOver, percPriceAuthority, percRefresh, percTradableLaunch, percTrade, percUpdatePrice, percWithdraw, percWithdrawInstructions } from "@/lib/perp-trade-tx";
import { percHolder, percVault } from "@/lib/perp-launch-tx";

// the engine's own client, loaded without type checking (it is vendored unchanged)
const lean = "../../programs/pumpfolio-perps/client/lean";
const U = 1_000_000n, k = fixture.keys;
const raw = (name: keyof typeof fixture.accounts) => ({ owner: fixture.accounts[name].owner, data: new Uint8Array(Buffer.from(fixture.accounts[name].data, "base64")) });
const sol = percFeed("SOL")!;

describe("PERC order rules", () => {
  it("an order against your own position only closes, and is cut to the position's size", () => {
    expect(percOrder(false, 25n * U, { long: true, size: 15n * U })).toEqual({ qty: 15n * U, reduces: true, cut: true });
    expect(percOrder(false, 5n * U, { long: true, size: 15n * U })).toEqual({ qty: 5n * U, reduces: true, cut: false });
    expect(percOrder(true, 5n * U, { long: true, size: 15n * U })).toEqual({ qty: 5n * U, reduces: false, cut: false });
    expect(percOrder(true, 5n * U, null)).toEqual({ qty: 5n * U, reduces: false, cut: false });
  });
  it("0.5% slippage lets a buy fill up to 0.5% above the price and a sell down to 0.5% below", () => {
    expect(percWorstPrice(100n * U, true, 50)).toBe(100_500_000n);
    expect(percWorstPrice(100n * U, false, 50)).toBe(99_500_000n);
  });
  it("10 coins at $60 on a 10x market need $60 of margin, and never less than the market's smallest margin", () => {
    expect(percMarginFor(10n * U, 60n * U, 1000n, U)).toBe(60n * U);
    expect(percMarginFor(1_000n, 60n * U, 1000n, U)).toBe(U);
  });
  it("refuses an order the account cannot margin or the pool cannot fill in one go, and never blocks a close", () => {
    const base = { price: 60n * U, free: 50n * U, imBps: 1000n, minMargin: U, maxFillQty: 100n * U };
    expect(percOrderProblem({ ...base, qty: 10n * U, reduces: false })).toMatch(/needs 60\.00 USDC/);
    expect(percOrderProblem({ ...base, qty: 5n * U, reduces: false })).toBeNull();
    expect(percOrderProblem({ ...base, qty: 500n * U, reduces: false })).toMatch(/at most 100/);
    expect(percOrderProblem({ ...base, qty: 500n * U, reduces: true })).toBeNull();
    expect(percOrderProblem({ ...base, qty: 0n, reduces: false })).not.toBeNull();
  });
  it("a 10x long is liquidated about 5% below its entry and a 10x short about 5% above", () => {
    const p = { size: 10n * U, equity: 100n * U, mark: 100n * U, mmBps: 500n };
    expect(percLiquidationPrice({ ...p, long: true })).toBe(94_736_842n);
    expect(percLiquidationPrice({ ...p, long: false })).toBe(104_761_904n);
    expect(percLiquidationPrice({ ...p, long: true, equity: 5_000n * U })).toBeNull();
  });
  it("reads typed amounts and prints coins", () => {
    expect(percParse("1.5")).toBe(1_500_000n); expect(percParse("0")).toBeNull(); expect(percParse("1e3")).toBeNull(); expect(percParse("-2")).toBeNull();
    expect(percMoney(1_234_567_890n)).toBe("1,234.56"); expect(percPrice(60_631_000n)).toBe("60.631");
  });
  it("finds the engine's refusal code in an error", () => {
    expect(percRefusalCode("Transaction simulation failed: custom program error: 0x82")).toBe(130);
    expect(percRefusalCode({ InstructionError: [3, { Custom: 107 }] })).toBe(107);
    expect(percRefusalCode("blockhash not found")).toBeNull();
  });
  it("a devnet launch grant covers the test pool, its buffer and its insurance", async () => {
    const { PERC_NETS, percPoolParts } = await import("@/lib/perp-network");
    expect(PERC_GRANT.launch).toBe(percPoolParts(PERC_NETS.devnet.poolSizes[0]).total);
    expect(PERC_POOL.total).toBe(PERC_POOL.deposit + PERC_POOL.buffer + PERC_POOL.insurance);
  });
  it("the pool commits at most nine tenths of what the engine allows, and one order a quarter of that", () => {
    const caps = percPoolCaps(50n * U, 1000n, 100_000n * U);
    expect(caps.maxInvQty).toBe(1_800_000_000n); // $100,000 / 10 x 10 leverage = 2,000 coins at $50, x 0.9
    expect(caps.maxFillQty).toBe(450_000_000n);
  });
});

describe("PERC account readers", () => {
  it("read the same fields as the engine's own parsers from accounts saved from a real run", async () => {
    const P = await import(/* @vite-ignore */ `${lean}/parsers.ts`);
    const buf = (n: keyof typeof fixture.accounts) => Buffer.from(fixture.accounts[n].data, "base64");
    const theirs = P.parsePortfolio(buf("trader")), mine = percReadPortfolio(raw("trader").data)!;
    expect(mine).toMatchObject({ dex: theirs.dex.toBase58(), owner: theirs.owner.toBase58(), capital: theirs.capital, lockedMargin: theirs.totalLockedMm });
    expect(mine.legs).toEqual([{ market: k.market, long: true, size: U, lockedMargin: theirs.legs[0].lockedMm, unpaid: theirs.legs[0].posPnl }]);
    const pool = percReadPortfolio(raw("pool").data)!;
    expect(pool.matcher).toBe(k.rules); expect(pool.legs[0]).toMatchObject({ long: false, size: U });
    const m = P.parseMarket(buf("market")), mm = percReadMarket(raw("market").data)!;
    expect(mm).toEqual({ active: true, marketId: m.marketId, dex: m.dex.toBase58(), oracleAuth: m.oracleAuth.toBase58(), mark: m.markPrice, imBps: m.imBps, mmBps: m.mmBps, feeBps: m.tradeFeeBps, minMargin: m.minMm, oiLong: m.oiLong, oiShort: m.oiShort, launcher: m.rewardRecipient.toBase58() });
    const c = P.parseOracleAmmCtx(buf("rules")), cc = percReadPoolRules(raw("rules").data)!;
    expect(cc).toEqual({ pool: c.lpPfl.toBase58(), dex: c.dex.toBase58(), marketId: c.slots[0].marketId, feed: c.slots[0].feedAccount.toBase58(), maxInvQty: c.slots[0].maxInvQty, maxFillQty: c.slots[0].maxFillQty, lastPrice: c.lastQuote.execPrice, lastQty: c.lastQuote.fillQty });
    const a = P.parseAdapterConfig(buf("cfg"));
    expect(percReadPriceLink(raw("cfg").data)).toEqual({ market: a.market.toBase58(), feed: a.feed.toBase58(), feedId: a.feedId.toString("hex"), feedType: 1, flags: 2 });
    const f = percReadFeed(raw("feed").data)!;
    expect(f.price).toBe(P.readOracleFeed(1, buf("feed"), 1_000_000_000n, { slot: 1n << 60n, unixTs: BigInt(f.publishedAt) }).price);
  });
  it("answer null for anything else", () => {
    expect(percReadPortfolio(raw("market").data)).toBeNull(); expect(percReadMarket(raw("trader").data)).toBeNull();
    expect(percReadPoolRules(new Uint8Array(1856))).toBeNull(); expect(percReadFeed(new Uint8Array(134))).toBeNull(); expect(percReadPortfolio(null)).toBeNull();
  });
});

describe("PERC market listing", () => {
  it("names the wallet that collects the fees as the launcher, also when Pyth posts the price", async () => {
    const read = percReadMarket(raw("market").data)!;
    expect(read.launcher).toBe(k.launcher); expect(read.launcher).not.toBe(k.priceAuthority); expect(read.dex).toBe(k.dex);
  });
});

describe("PERC pool listing", () => {
  const good = () => ({ engine: k.engine, market: k.market, dex: k.dex, launcher: k.launcher, coin: PERC_TEST_COIN, symbol: "SOL", cfg: k.cfg, rules: k.rules, pool: k.pool, priceAuthority: k.priceAuthority,
    accounts: { market: raw("market"), cfg: raw("cfg"), rules: raw("rules"), pool: raw("pool") } });
  it("lists a pool whose market, price link, rules and pool account all agree on chain", () => { expect(percPoolProblem(good())).toBeNull(); });
  it("accepts a custom coin feed even when its ticker is SOL", () => {
    const feed = Keypair.generate().publicKey, cfg = raw("cfg"), rules = raw("rules");
    const cfgData = Uint8Array.from(cfg.data), rulesData = Uint8Array.from(rules.data);
    cfgData[5] = 0; cfgData.set(feed.toBytes(), 72); rulesData.set(feed.toBytes(), 424);
    expect(percPoolProblem({ ...good(), feed: { symbol: "SOL", feed: feed.toBase58(), custom: { slots: 150n } }, accounts: { ...good().accounts, cfg: { ...cfg, data: cfgData }, rules: { ...rules, data: rulesData } } })).toBeNull();
  });
  it("refuses a market that is no longer open, and one whose fee is above what markets here charge", () => {
    const bent = (change: (v: DataView) => void) => { const data = Uint8Array.from(raw("market").data); change(new DataView(data.buffer)); return { ...good(), accounts: { ...good().accounts, market: { ...raw("market"), data } } }; };
    for (const status of [1, 2, 3]) expect(percPoolProblem(bent((v) => v.setUint8(4, status)))).toMatch(/no new positions/);
    expect(percPoolProblem(bent((v) => v.setBigUint64(152, PERC_MOST_FEE_BPS, true)))).toBeNull(); for (const fee of [PERC_MOST_FEE_BPS + 1n, 1_000n]) expect(percPoolProblem(bent((v) => v.setBigUint64(152, fee, true)))).toMatch(/fee is above 1%/);
  });
  it("refuses a ticker priced by another coin's feed, so a market named BTC cannot follow SOL", () => { expect(percPoolProblem({ ...good(), symbol: "BTC" })).toMatch(/BTC price feed/); });
  it("refuses a coin with no live feed, another margin coin, someone else's pool, and accounts owned by another program", () => {
    expect(percPoolProblem({ ...good(), symbol: "HYPE" })).toMatch(/no live price feed/);
    expect(percPoolProblem({ ...good(), coin: k.dex })).toMatch(/not margined in a coin/);
    expect(percPoolProblem({ ...good(), launcher: k.traderWallet })).not.toBeNull();
    expect(percPoolProblem({ ...good(), accounts: { ...good().accounts, pool: raw("trader") } })).toMatch(/not open to traders/);
    expect(percPoolProblem({ ...good(), accounts: { ...good().accounts, rules: { ...raw("rules"), owner: k.engine } } })).toMatch(/rules/);
    expect(percPoolProblem({ ...good(), priceAuthority: k.launcher })).toMatch(/price feed/);
    const bent = (at: number, value: number) => { const data = Uint8Array.from(raw("cfg").data); data[at] = value; return { ...good(), accounts: { ...good().accounts, cfg: { ...raw("cfg"), data } } }; };
    expect(percPoolProblem(bent(7, 3))).toMatch(/price feed/); // a second, launcher-chosen quote feed
    expect(percPoolProblem(bent(7, 10))).toMatch(/price feed/); // a hybrid price
    expect(percPoolProblem(bent(5, 0))).toMatch(/price feed/); // not a Pyth account
    expect(percPoolProblem({ ...good(), accounts: { ...good().accounts, cfg: null } })).not.toBeNull();
  });
});

describe("PERC trading transactions", () => {
  const wallet = Keypair.generate().publicKey, dex = Keypair.generate().publicKey, market = Keypair.generate().publicKey, cfg = Keypair.generate().publicKey, rules = Keypair.generate().publicKey, pool = Keypair.generate().publicKey, account = Keypair.generate().publicKey;
  const program = new PublicKey(PERC_PROGRAM), adapter = new PublicKey(PERC_ADAPTER), matcher = new PublicKey(PERC_MATCHER), coin = new PublicKey(PERC_TEST_COIN), feed = new PublicKey(sol.feed);
  type Ix = { programId: PublicKey; keys: { pubkey: PublicKey; isSigner: boolean; isWritable: boolean }[]; data: Uint8Array };
  const flat = (i: Ix) => `${i.programId.toBase58()} ${Buffer.from(i.data).toString("hex")} ${i.keys.map((x) => `${x.pubkey.toBase58()}${x.isSigner ? "S" : ""}${x.isWritable ? "W" : ""}`).join(",")}`;
  const same = (a: Ix, b: Ix) => expect(flat(a)).toBe(flat(b));
  it("match the engine's own client byte for byte", async () => {
    const E = await import(/* @vite-ignore */ `${lean}/instructions.ts`);
    const V = { dex, mint: coin, vault: percVault(dex)[0] }, v = { dex, wallet }, source = percHolder(coin, wallet), id = Buffer.from(sol.feedId, "hex");
    same(percInitAccount({ dex, account, owner: wallet }), E.initPortfolio(program, { dex, portfolio: account, owner: wallet }));
    same(percDeposit(v, account, 7n), E.depositCollateral(program, V, { portfolio: account, depositor: wallet, sourceToken: source, amount: 7n }));
    same(percWithdraw(v, account, 7n), E.withdrawCollateral(program, V, { portfolio: account, owner: wallet, destToken: source, amount: 7n }));
    same(percFundInsurance(v, market, 9n), E.depositInsurance(program, V, { market, depositor: wallet, sourceToken: source, amount: 9n }));
    same(percFundBuffer(v, market, 9n), E.depositBuffer(program, V, { market, depositor: wallet, sourceToken: source, amount: 9n }));
    same(percRefresh({ dex, market, account }), E.refreshLeg(program, { dex, market, portfolio: account }));
    const feeTo = percHolder(coin, wallet), takerAccount = pool;
    same(percLiquidate({ dex, market, account, feeTo }), E.liquidate(program, V, { market, portfolio: account, liquidatorToken: feeTo }));
    same(percTakeOver({ dex, market, account, feeTo, takerAccount, taker: wallet }), E.liquidate(program, V, { market, portfolio: account, liquidatorToken: feeTo, mode: 1, reqQty: 0n, liqPortfolio: takerAccount, liqOwner: wallet }));
    same(percTakeOver({ dex, market, account, feeTo, takerAccount, taker: wallet, qty: 5n }), E.liquidate(program, V, { market, portfolio: account, liquidatorToken: feeTo, mode: 1, reqQty: 5n, liqPortfolio: takerAccount, liqOwner: wallet }));
    same(percBindPool({ account: pool, owner: wallet, rules }), E.setPortfolioMatcher(program, { portfolio: pool, owner: wallet, matcherCtx: rules }));
    same(percInitPriceLink({ cfg, payer: wallet, market, feed: sol }), E.adapterInit(adapter, { cfg, payer: wallet, percolator: program, market, feed, feedType: 1, maxFeedAge: PERC_FEED_AGE, maxConfBps: PERC_FEED_CONF_BPS, fundingBpsPerStep: 0n, feedId: id }));
    same(percUpdatePrice({ cfg, market, feed }), E.adapterCrank(adapter, { cfg, market, feed, percolator: program }));
    expect(percPriceAuthority(cfg)[0].toBase58()).toBe(E.deriveOracleAuth(adapter, cfg)[0].toBase58());
    same(percInitPoolRules({ rules, pool, market, marketId: 1n, cfg, feed: sol, maxInvQty: 400n, maxFillQty: 100n }),
      E.oracleAmmInit(matcher, { ctx: rules, percolator: program, lpPortfolio: pool, ...PERC_AMM, markets: [{ marketId: 1n, feed, feedType: 1, feedId: id, market, adapterCfg: cfg, maxInvQty: 400n, maxFillQty: 100n, maxFeedAge: PERC_FEED_AGE, maxConfBps: PERC_FEED_CONF_BPS }] }));
    for (const long of [true, false]) same(percTrade({ dex, account, trader: wallet, pool, rules, market, feed, long, qty: 5n, worstPrice: 77n }),
      E.tradeWithMatcher(program, { dex, takerPortfolio: account, taker: wallet, lpPortfolio: pool, matcherProgram: matcher, matcherCtx: rules, legs: [{ market, mode: 4, takerIsLong: long, maxQty: 5n, limitPrice: 77n }], extraAccounts: [feed] }));
  });
  const K = { dex, market, cfg, rules, pool, feed };
  it("an order updates the price first, then settles each side's open position, then trades", () => {
    const o = { trader: wallet, account, long: true, qty: 5n, worstPrice: 1n, updatePrice: true };
    expect(percOrderInstructions(K, { ...o, traderOpen: true, poolOpen: true }).map((i) => i.data[0])).toEqual([1, 10, 10, 23]);
    expect(percOrderInstructions(K, { ...o, traderOpen: false, poolOpen: false }).map((i) => i.data[0])).toEqual([1, 23]);
    expect(percOrderInstructions(K, { ...o, updatePrice: false, traderOpen: false, poolOpen: true }).map((i) => i.data[0])).toEqual([10, 23]);
  });
  it("refuses a pool trading against itself and an empty order", () => {
    expect(() => percTrade({ dex, account: pool, trader: wallet, pool, rules, market, feed, long: true, qty: 1n, worstPrice: 0n })).toThrow(/runs the pool/);
    expect(() => percTrade({ dex, account, trader: wallet, pool, rules, market, feed, long: true, qty: 0n, worstPrice: 0n })).toThrow();
  });
  it("a withdrawal with an open position settles it first and carries its market", () => {
    const open = percWithdrawInstructions(K, { wallet, account, units: 1n, updatePrice: true, open: true, unpaid: false });
    expect(open.map((i) => i.data[0])).toEqual([1, 10, 7]);
    expect(open[2]!.keys.at(-1)!.pubkey.equals(market)).toBe(true);
    expect(percWithdrawInstructions(K, { wallet, account, units: 1n, updatePrice: true, open: false, unpaid: false }).map((i) => i.data[0])).toEqual([7]);
  });
  it("a first deposit opens the wallet's own account, found again from the wallet and the exchange alone", async () => {
    const mine = await percAccountOf(wallet, dex), first = await percDepositInstructions(K, { wallet, units: 5n, accountRent: 1 });
    expect(first).toHaveLength(3); expect(first[1]!.keys[1]!.pubkey.equals(mine)).toBe(true);
    expect(await percDepositInstructions(K, { wallet, units: 5n, accountRent: null })).toHaveLength(1);
  });
  it("a tradable launch is three transactions that each fit Solana's size limit, and refuses another coin's feed", async () => {
    const brief: PercBrief = { name: "N".repeat(28), symbol: "SOL", price: 60.6, leverage: 10, feeBps: 10 };
    const L = await percTradableLaunch(brief, sol, { payer: wallet, dex, market, cfg, rules }, { dex: 1, market: 1, cfg: 1, account: 1, rules: 1 });
    for (const part of [L.market, L.pool, L.open]) { const tx = new Transaction().add(...part); tx.feePayer = wallet; tx.recentBlockhash = PublicKey.default.toBase58(); expect(tx.serializeMessage().length + 64 * tx.compileMessage().header.numRequiredSignatures + 1).toBeLessThanOrEqual(1232); }
    expect(L.market[3]!.keys[3]!.pubkey.equals(percPriceAuthority(cfg)[0])).toBe(true);
    expect(L.poolAccount.equals(await percAccountOf(wallet, dex))).toBe(true);
    expect(percParams(brief).initPrice).toBe(60_600_000n);
    await expect(percTradableLaunch({ ...brief, symbol: "BTC" }, sol, { payer: wallet, dex, market, cfg, rules }, { dex: 1, market: 1, cfg: 1, account: 1, rules: 1 })).rejects.toThrow(/does not belong/);
  });
});
