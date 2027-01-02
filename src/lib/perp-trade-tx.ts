/**
 * PERC trading transactions on the Percolator engine: the pool behind a market, a trader's deposits and withdrawals,
 * and an order against the pool. Pure builders, each approved by one wallet; checked byte for byte against the
 * engine's own client in `src/test/perp-trade.test.ts`. Load only by dynamic import.
 */
import { Buffer } from "buffer";
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { PERC_DEX_SIZE, PERC_MARKET_SIZE, PERC_MEMO_PROGRAM, PERC_PROGRAM, percMemo, percParams, type PercBrief } from "./perp-launch";
import { percCreateMarket, percHolder, percInitDex, percVault } from "./perp-launch-tx";
import { PERC_ADAPTER, PERC_ADAPTER_CFG_SIZE, PERC_AMM, PERC_AMM_CTX_SIZE, PERC_FEED_AGE, PERC_FEED_CONF_BPS, PERC_MATCHER, PERC_POOL, PERC_PORTFOLIO_SIZE, PERC_TEST_COIN, percIsPoolSize, percPoolCaps } from "./perp-trade";
import { PERC_NET, percMargin, percPoolParts, type PercMargin } from "./perp-network";

const PROGRAM = new PublicKey(PERC_PROGRAM), ADAPTER = new PublicKey(PERC_ADAPTER), MATCHER = new PublicKey(PERC_MATCHER), COIN = new PublicKey(PERC_TEST_COIN);
const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const w = (pubkey: PublicKey, isSigner = false) => ({ pubkey, isWritable: true, isSigner }), r = (pubkey: PublicKey, isSigner = false) => ({ pubkey, isWritable: false, isSigner });
const ix = (programId: PublicKey, keys: ReturnType<typeof w>[], data: Buffer) => new TransactionInstruction({ programId, keys, data });
const amount = (op: number, units: bigint) => { const d = Buffer.alloc(9); d.writeUInt8(op, 0); d.writeBigUInt64LE(units, 1); return d; };

/** The seed of a wallet's trading account on an exchange: one account per wallet and exchange, found without a search. */
export const percAccountSeed = (dex: PublicKey) => dex.toBase58().slice(0, 32);
export const percAccountOf = (wallet: PublicKey, dex: PublicKey) => PublicKey.createWithSeed(wallet, percAccountSeed(dex), PROGRAM);
export const percPriceAuthority = (cfg: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("orac"), cfg.toBuffer()], ADAPTER);

/** `coin` is the market's margin coin; left out, it is the network's default one. */
type Vault = { dex: PublicKey; wallet: PublicKey; coin?: PublicKey };
const vaultKeys = (v: Vault, first: ReturnType<typeof w>[]) => [...first, r(v.wallet, true), w(percHolder(v.coin ?? COIN, v.wallet)), r(v.coin ?? COIN), w(percVault(v.dex)[0]), r(TOKEN_PROGRAM_ID)];

/** Engine op 5: turns a fresh account into `owner`'s trading account. */
export const percInitAccount = (a: { dex: PublicKey; account: PublicKey; owner: PublicKey }) => ix(PROGRAM, [w(a.dex), w(a.account), r(a.owner, true)], Buffer.from([5]));
/** Engine op 6: moves coins from the wallet into a trading account. */
export const percDeposit = (v: Vault, account: PublicKey, units: bigint) => ix(PROGRAM, vaultKeys(v, [w(v.dex), w(account)]), amount(6, units));
/** Engine op 7: moves free coins back to the wallet. `openMarkets` are the markets of the account's open positions; each must be refreshed first. */
export const percWithdraw = (v: Vault, account: PublicKey, units: bigint, openMarkets: PublicKey[] = []) => ix(PROGRAM, [...vaultKeys(v, [w(v.dex), w(account)]), ...openMarkets.map((m) => r(m))], amount(7, units));
/** Engine op 8: adds to a market's insurance. */
export const percFundInsurance = (v: Vault, market: PublicKey, units: bigint) => ix(PROGRAM, vaultKeys(v, [w(v.dex), w(market)]), amount(8, units));
/** Engine op 24: adds to a market's bad-debt buffer. */
export const percFundBuffer = (v: Vault, market: PublicKey, units: bigint) => ix(PROGRAM, vaultKeys(v, [w(v.dex), w(market)]), amount(24, units));
/** Engine op 10: settles a position at the market's current price. Anyone may send it. */
export const percRefresh = (a: { dex: PublicKey; market: PublicKey; account: PublicKey }) => ix(PROGRAM, [w(a.dex), w(a.market), w(a.account)], Buffer.from([10, 0]));
/**
 * Engine op 12: closes a position whose account has fallen below the market's liquidation margin. Anyone may send it,
 * with no signature of the account's owner; the engine refuses it for a healthy account and pays the liquidation fee
 * to `feeTo`, a token account of the margin coin.
 */
export const percLiquidate = (a: { dex: PublicKey; market: PublicKey; account: PublicKey; feeTo: PublicKey; coin?: PublicKey }) => ix(PROGRAM, [w(a.dex), w(a.market), w(a.account), w(a.feeTo), r(a.coin ?? COIN), w(percVault(a.dex)[0]), r(TOKEN_PROGRAM_ID)], Buffer.from([12]));
/** Engine op 22: lets anyone trade against `account` at the prices `rules` quotes. */
export const percBindPool = (a: { account: PublicKey; owner: PublicKey; rules: PublicKey }) => ix(PROGRAM, [w(a.account), r(a.owner, true), r(a.rules)], Buffer.from([22]));

/** A market's price source: one of Pyth's feeds, or (`custom`) a PERC price account read in slots with its own pool quoting. */
export type PercFeedLink = { symbol: string; feed: string; feedId: string } | { symbol: string; feed: string; custom: { slots: bigint; confBps: bigint; amm: { [K in keyof typeof PERC_AMM]: bigint } } };
/** Price link op 0: the market's price comes only from the `feed` account. The link has no owner afterwards. */
export function percInitPriceLink(a: { cfg: PublicKey; payer: PublicKey; market: PublicKey; feed: PercFeedLink }): TransactionInstruction {
  const own = "custom" in a.feed ? a.feed.custom : null;
  const d = Buffer.alloc(own ? 28 : 60); d.writeUInt8(0, 0); d.writeUInt8(percPriceAuthority(a.cfg)[1], 1); d.writeUInt8(own ? 0 : 1, 2); d.writeUInt8(0, 3);
  d.writeBigUInt64LE(own ? own.slots : PERC_FEED_AGE, 4); d.writeBigUInt64LE(own ? own.confBps : PERC_FEED_CONF_BPS, 12); d.writeBigUInt64LE(0n, 20);
  if (!("custom" in a.feed)) Buffer.from(a.feed.feedId, "hex").copy(d, 28);
  return ix(ADAPTER, [w(a.cfg, true), r(a.payer), r(PROGRAM), r(a.market), r(new PublicKey(a.feed.feed))], d);
}
/** Price link op 1: copies the feed's price into the market, within the market's step. Anyone may send it. */
export const percUpdatePrice = (a: { cfg: PublicKey; market: PublicKey; feed: PublicKey }) => ix(ADAPTER, [w(a.cfg), w(a.market), r(a.feed), r(percPriceAuthority(a.cfg)[0]), r(PROGRAM)], Buffer.from([1]));

/** Pool op 0: the quoting rules for one market, fixed for good. They quote for `pool` only and read the same feed as the market. */
export function percInitPoolRules(a: { rules: PublicKey; pool: PublicKey; market: PublicKey; marketId: bigint; cfg: PublicKey; feed: PercFeedLink; maxInvQty: bigint; maxFillQty: bigint }): TransactionInstruction {
  const own = "custom" in a.feed ? a.feed.custom : null, amm = own ? own.amm : PERC_AMM;
  const d = Buffer.alloc(64 + 80 + 8); d.writeUInt8(0, 0); d.writeUInt8(0, 1); d.writeUInt8(1, 2);
  [amm.baseSpreadBps, amm.reduceSpreadBps, amm.maxSkewBps, amm.impactBps, amm.confMultBps, amm.maxUtilBps].forEach((v, i) => d.writeBigUInt64LE(v, 4 + 8 * i));
  d.writeUInt8(own ? 0 : 1, 64); d.writeUInt8(own ? 0 : 1, 65);
  [a.marketId, a.maxInvQty, a.maxFillQty, own ? own.slots : PERC_FEED_AGE, own ? own.confBps : PERC_FEED_CONF_BPS].forEach((v, i) => d.writeBigUInt64LE(v, 72 + 8 * i));
  if (!("custom" in a.feed)) Buffer.from(a.feed.feedId, "hex").copy(d, 112);
  return ix(MATCHER, [w(a.rules, true), r(a.pool), r(PROGRAM), r(new PublicKey(a.feed.feed)), r(a.market), r(a.cfg)], d);
}

/**
 * Engine op 23: one order against the pool, signed by the trader only. It buys (`long`) or sells up to `qty` at the
 * pool's quote, never past `worstPrice`; the engine closes an opposite position before it opens a new one.
 */
export function percTrade(a: { dex: PublicKey; account: PublicKey; trader: PublicKey; pool: PublicKey; rules: PublicKey; market: PublicKey; feed: PublicKey; long: boolean; qty: bigint; worstPrice: bigint }): TransactionInstruction {
  if (a.qty <= 0n) throw new Error("The order size must be above zero.");
  if (a.account.equals(a.pool)) throw new Error("This wallet runs the pool, so it cannot trade against it.");
  const d = Buffer.alloc(20); d.writeUInt8(23, 0); d.writeUInt8(1, 1); d.writeUInt8(4, 2); d.writeUInt8(a.long ? 1 : 0, 3); d.writeBigUInt64LE(a.qty, 4); d.writeBigUInt64LE(a.worstPrice, 12);
  return ix(PROGRAM, [w(a.dex), w(a.account), r(a.trader, true), w(a.pool), r(MATCHER), w(a.rules), w(a.market), r(a.feed)], d);
}

export type PercMarketKeys = { dex: PublicKey; market: PublicKey; cfg: PublicKey; rules: PublicKey; pool: PublicKey; feed: PublicKey; /** The market's margin coin when it is not the network's default one. */ coin?: PublicKey };
/** An order with what must come before it in the same transaction: a price update when asked, then a refresh of each side's open position. */
export function percOrderInstructions(k: PercMarketKeys, o: { trader: PublicKey; account: PublicKey; long: boolean; qty: bigint; worstPrice: bigint; updatePrice: boolean; traderOpen: boolean; poolOpen: boolean }): TransactionInstruction[] {
  return [
    ...(o.updatePrice ? [percUpdatePrice(k)] : []),
    ...(o.traderOpen ? [percRefresh({ dex: k.dex, market: k.market, account: o.account })] : []),
    ...(o.poolOpen ? [percRefresh({ dex: k.dex, market: k.market, account: k.pool })] : []),
    percTrade({ dex: k.dex, account: o.account, trader: o.trader, pool: k.pool, rules: k.rules, market: k.market, feed: k.feed, long: o.long, qty: o.qty, worstPrice: o.worstPrice }),
  ];
}
/** A deposit, opening the wallet's trading account first when it does not exist yet. */
export async function percDepositInstructions(k: Pick<PercMarketKeys, "dex" | "coin">, o: { wallet: PublicKey; units: bigint; accountRent: number | null }): Promise<TransactionInstruction[]> {
  const account = await percAccountOf(o.wallet, k.dex);
  return [
    ...(o.accountRent === null ? [] : [SystemProgram.createAccountWithSeed({ fromPubkey: o.wallet, basePubkey: o.wallet, seed: percAccountSeed(k.dex), newAccountPubkey: account, space: PERC_PORTFOLIO_SIZE, lamports: o.accountRent, programId: PROGRAM }), percInitAccount({ dex: k.dex, account, owner: o.wallet })]),
    percDeposit({ dex: k.dex, wallet: o.wallet, ...(k.coin ? { coin: k.coin } : {}) }, account, o.units),
  ];
}
/** Engine op 17: pays an account the gain it is still owed on a market that has been resolved. Anyone may send it. */
export const percClaimEnded = (a: { dex: PublicKey; market: PublicKey; account: PublicKey }) => ix(PROGRAM, [w(a.dex), w(a.market), w(a.account)], Buffer.from([17]));
/**
 * A withdrawal. An open or unpaid position is settled first, and an open one rides along so the engine can check the
 * margin left. On a market that is `ended` an unpaid gain is claimed instead: the engine refuses to settle there.
 */
export function percWithdrawInstructions(k: PercMarketKeys, o: { wallet: PublicKey; account: PublicKey; units: bigint; updatePrice: boolean; open: boolean; unpaid: boolean; ended?: boolean }): TransactionInstruction[] {
  const claim = !!o.ended && o.unpaid && !o.open;
  return [
    ...(o.updatePrice && o.open ? [percUpdatePrice(k)] : []),
    ...(claim ? [percClaimEnded({ dex: k.dex, market: k.market, account: o.account })] : o.open || o.unpaid ? [percRefresh({ dex: k.dex, market: k.market, account: o.account })] : []),
    percWithdraw({ dex: k.dex, wallet: o.wallet, ...(k.coin ? { coin: k.coin } : {}) }, o.account, o.units, o.open ? [k.market] : []),
  ];
}

/**
 * Engine op 12 in takeover mode: `taker` moves the position of an account below the liquidation margin into its own
 * trading account at the market price, `qty` of it or all of it when left out. Only the taker signs. The engine
 * refuses it for a healthy account.
 */
export function percTakeOver(a: { dex: PublicKey; market: PublicKey; account: PublicKey; feeTo: PublicKey; takerAccount: PublicKey; taker: PublicKey; qty?: bigint; coin?: PublicKey }): TransactionInstruction {
  const d = Buffer.alloc(10); d.writeUInt8(12, 0); d.writeUInt8(1, 1); d.writeBigUInt64LE(a.qty ?? 0n, 2);
  return ix(PROGRAM, [w(a.dex), w(a.market), w(a.account), w(a.feeTo), r(a.coin ?? COIN), w(percVault(a.dex)[0]), r(TOKEN_PROGRAM_ID), w(a.takerAccount), r(a.taker, true)], d);
}
/**
 * A liquidation, after a price update when asked. The engine settles the position itself, so no refresh comes before
 * it (a refresh of an account that cannot pay is refused). Each PERC exchange has one market, so no other position
 * rides along.
 */
export function percLiquidateInstructions(k: PercMarketKeys, o: { account: PublicKey; feeTo: PublicKey; updatePrice: boolean }): TransactionInstruction[] {
  return [...(o.updatePrice ? [percUpdatePrice(k)] : []), percLiquidate({ dex: k.dex, market: k.market, account: o.account, feeTo: o.feeTo, ...(k.coin ? { coin: k.coin } : {}) })];
}

/**
 * A takeover that is closed against the market's pool in the same transaction. `long` is the side of the position taken
 * over; the closing order is the other side. `qty` is what is asked for and what is closed. The pool fills at most
 * `maxFill` in one order, so a larger `qty` is closed in several; without it there is one order.
 *
 * The engine hands over no more than is left of the position when this lands, and an order has no "only reduce" that works
 * against every pool, so with a part gone the closing orders would be too large and open the opposite position. Therefore the
 * last step takes one unit (a millionth) of the taker's own free money back to its wallet and names no market: the engine
 * refuses a withdrawal while the account holds a position on a market that is not named, and with it all of this. So it
 * lands only when the taker ends without any open position. It needs what the taker has before it: one unit of free money
 * and, as `feeTo` does, an account of its wallet for the margin coin. It does not bound what the closing costs; `worstPrice` does.
 */
export function percTakeOverAndClose(k: PercMarketKeys, o: { account: PublicKey; taker: PublicKey; takerAccount: PublicKey; feeTo: PublicKey; long: boolean; qty: bigint; maxFill?: bigint; worstPrice: bigint; updatePrice: boolean; poolOpen: boolean }): TransactionInstruction[] {
  if (o.qty <= 0n) throw new Error("A takeover needs a size above zero.");
  const most = o.maxFill && o.maxFill > 0n ? o.maxFill : o.qty, orders: bigint[] = [];
  for (let left = o.qty; left > 0n; left -= most) orders.push(left < most ? left : most);
  return [
    ...(o.updatePrice ? [percUpdatePrice(k)] : []),
    percTakeOver({ dex: k.dex, market: k.market, account: o.account, feeTo: o.feeTo, takerAccount: o.takerAccount, taker: o.taker, qty: o.qty, ...(k.coin ? { coin: k.coin } : {}) }),
    ...(o.poolOpen ? [percRefresh({ dex: k.dex, market: k.market, account: k.pool })] : []),
    ...orders.map((qty) => percTrade({ dex: k.dex, account: o.takerAccount, trader: o.taker, pool: k.pool, rules: k.rules, market: k.market, feed: k.feed, long: !o.long, qty, worstPrice: o.worstPrice })),
    percWithdraw({ dex: k.dex, wallet: o.taker, ...(k.coin ? { coin: k.coin } : {}) }, o.takerAccount, 1n),
  ];
}

export type PercTradableKeys = { payer: PublicKey; dex: PublicKey; market: PublicKey; cfg: PublicKey; rules: PublicKey };
export type PercTradableRents = { dex: number; market: number; cfg: number; account: number; rules: number };
/**
 * A tradable launch, as three transactions the launcher approves together. The first creates the exchange and the
 * market, priced by Pyth's feed, and carries the launch note. The second links the price and funds the pool, the
 * bad-debt buffer and the insurance from the launcher's own coins. The third fixes the pool's quoting rules and
 * opens the pool to traders. The exchange, market, price-link and rules keys sign next to the launcher.
 * With `fees`, the market's trade fees belong for good to `fees.to` instead of the launcher, and the first transaction
 * sends that key `fees.gas` lamports for its network fees; the pool stays the launcher's either way.
 */
export async function percTradableLaunch(brief: PercBrief, feed: PercFeedLink, k: PercTradableKeys, rents: PercTradableRents, poolDeposit: bigint = PERC_POOL.deposit, fees?: { to: PublicKey; gas: bigint }, margin?: PercMargin, /** A project market with a pool below the offered sizes and its own smallest margin (metric markets). */ small?: { minMargin: bigint }): Promise<{ market: TransactionInstruction[]; pool: TransactionInstruction[]; open: TransactionInstruction[]; poolAccount: PublicKey }> {
  if (feed.symbol !== brief.symbol) throw new Error("The price feed does not belong to this coin.");
  if (!small && (margin ? !percMargin(margin.coin)?.poolSizes.includes(poolDeposit) : !percIsPoolSize(poolDeposit))) throw new Error("That pool size is not offered.");
  if (small && (small.minMargin <= 0n || small.minMargin * 10n > poolDeposit / 10n)) throw new Error("That smallest margin leaves the pool unable to take an order.");
  const coin = margin ? new PublicKey(margin.coin) : COIN, freezable = margin ? margin.freezable : PERC_NET.coinFreezable;
  const parts = small ? percPoolParts(poolDeposit, poolDeposit) : percPoolParts(poolDeposit), params = small ? { ...percParams(brief), minMm: small.minMargin } : percParams(brief), caps = percPoolCaps(params.initPrice, params.imBps, poolDeposit), pool = await percAccountOf(k.payer, k.dex), v = { dex: k.dex, wallet: k.payer, coin };
  const fresh = (key: PublicKey, space: number, lamports: number, owner: PublicKey) => SystemProgram.createAccount({ fromPubkey: k.payer, newAccountPubkey: key, space, lamports, programId: owner });
  return {
    poolAccount: pool,
    market: [
      fresh(k.dex, PERC_DEX_SIZE, rents.dex, PROGRAM), percInitDex({ dex: k.dex, payer: k.payer, mint: coin, allowFreeze: freezable }),
      fresh(k.market, PERC_MARKET_SIZE, rents.market, PROGRAM), percCreateMarket({ dex: k.dex, market: k.market, mint: coin, launcher: k.payer, ...(fees ? { feesTo: fees.to } : {}), priceBy: percPriceAuthority(k.cfg)[0], params }),
      new TransactionInstruction({ programId: new PublicKey(PERC_MEMO_PROGRAM), keys: [], data: Buffer.from(percMemo(brief), "utf8") }),
      ...(fees && fees.gas > 0n ? [SystemProgram.transfer({ fromPubkey: k.payer, toPubkey: fees.to, lamports: fees.gas })] : []),
    ],
    pool: [
      fresh(k.cfg, PERC_ADAPTER_CFG_SIZE, rents.cfg, ADAPTER), percInitPriceLink({ cfg: k.cfg, payer: k.payer, market: k.market, feed }),
      ...(await percDepositInstructions({ dex: k.dex, coin }, { wallet: k.payer, units: parts.deposit, accountRent: rents.account })),
      percFundBuffer(v, k.market, parts.buffer), percFundInsurance(v, k.market, parts.insurance),
    ],
    open: [
      fresh(k.rules, PERC_AMM_CTX_SIZE, rents.rules, MATCHER),
      percInitPoolRules({ rules: k.rules, pool, market: k.market, marketId: 1n, cfg: k.cfg, feed, ...caps }),
      percBindPool({ account: pool, owner: k.payer, rules: k.rules }),
    ],
  };
}
