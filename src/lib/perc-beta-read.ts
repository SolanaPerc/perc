/**
 * Reading the beta market from Solana. Pure: accounts in, facts out. Loaded only by dynamic import (it needs web3.js).
 *
 * Every account is checked for who owns it, what it is and which exchange it belongs to before one number of it is used.
 * A wrong owner, size or link is an unreadable part, not a part with other numbers. Everything that was fixed for ever
 * when the market was made, and the pool's rules, are compared with the ones this page was built for; a difference stops
 * everything that adds risk, and a market with other fixed terms is not there for anybody without money in it.
 * Only the exchange and its vault have to be there to take money out. PERC's pool, the price and, once it has ended, the
 * market itself can go away while people still have money here; such a part is named in `differs` and read as empty.
 * An address that holds only SOL counts as empty: anybody can send some to an account that was closed.
 */
import { PublicKey } from "@solana/web3.js";
import { PERC_BETA_USDC, PERC_BETA_WORDS, percBetaPlace, percBetaUsd, type PercBetaAddresses, type PercBetaView } from "./perc-beta";
import { PERC_BETA_FIRST, percBetaDepthProblem, percBetaEngine, percBetaPaused, percBetaSpec, type PercBetaDepth, type PercBetaPlace, type PercBetaSpec } from "./perc-beta-markets";
import type { PercBetaHealth } from "./perc-beta-health";
import { NOBODY, STATUS, TOKEN_PROGRAM, contractsOf, marketsOf, moneyOf, parseAdapter, parseCoinFeed, parseDex, parseMarket, parsePoolFeed, parsePortfolio, parsePropAmm, priceAuthorityOf, vaultOf, type Market, type Portfolio } from "./perc-engine-next";
import type { Engine } from "./perc-engine-table";
import { percUnlike } from "./perc-two";

export type PercBetaRaw = { owner: string; data: Uint8Array } | null;
export type PercBetaReading = {
  /** Which of the markets this is: its limits, its words. */
  spec: PercBetaSpec;
  slot: bigint; market: Market; feed: ReturnType<typeof parsePoolFeed>; rules: ReturnType<typeof parsePropAmm>; pool: Portfolio;
  /** All USDC in the exchange's vault. */
  vault: bigint;
  /** The wallet's trading account, when one was asked for. Null: that address holds nothing. */
  account: Portfolio | null;
  /** The wallet's own USDC. Null: not asked for. */
  wallet: bigint | null;
  /** The wallet has no USDC account on Solana now; money taken out needs one first. */
  noPurse: boolean;
  /** What on Solana differs from the terms this page was built for. */
  differs: string[];
  /** The part of it that nobody can ever change: with one of these it is not our market. */
  other: string[];
  /** The accounts that all of this was read from, in the order of `percBetaKeys`. */
  raw: readonly PercBetaRaw[];
};
export type PercBetaRead = { ok: true; reading: PercBetaReading } | { ok: false; why: string };

export const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const percBetaTokenAccount = (wallet: PublicKey): PublicKey =>
  PublicKey.findProgramAddressSync([wallet.toBytes(), TOKEN_PROGRAM.toBytes(), new PublicKey(PERC_BETA_USDC).toBytes()], ATA_PROGRAM)[0];

/** The accounts of one reading, always in this order. */
export function percBetaKeys(a: PercBetaAddresses, account?: string | null, wallet?: string | null): string[] {
  return [a.dex, a.market, a.adapter, a.feed, a.poolRules, a.poolAccount, vaultOf(new PublicKey(a.core), new PublicKey(a.dex)).toBase58(),
    ...(wallet ? [percBetaTokenAccount(new PublicKey(wallet)).toBase58()] : []), ...(account ? [account] : [])];
}
/** Stand-ins for a part that is gone. The pool counts as paused and the market as ended, without a price; nothing can be opened with either. */
const KEY = NOBODY, empty = (fields: Engine["market" | "propAmm"]) => Object.fromEntries(Object.entries(fields).map(([k, [, kind]]) => [k, kind === "key" ? KEY : kind === "u64" ? 0n : 0]));
const NO_POOL: Portfolio = { dex: KEY, owner: KEY, matcherCtx: KEY, capital: 0n, totalLockedMm: 0n, totalMm: 0n, totalIm: 0n, legs: [] };
const NO_FEED: PercBetaReading["feed"] = { price: 0n, conf: 0n, publishSlot: 0n, opened: 0n, last: 0n, lo: 0n, hi: 0n };
function tokens(raw: PercBetaRaw, holder: string): bigint | null {
  if (!raw || raw.owner !== TOKEN_PROGRAM.toBase58() || raw.data.length !== 165) return null;
  const at = (i: number) => new PublicKey(raw.data.subarray(i, i + 32)).toBase58();
  if (at(0) !== PERC_BETA_USDC || at(32) !== holder) return null;
  return new DataView(raw.data.buffer, raw.data.byteOffset, raw.data.byteLength).getBigUint64(64, true);
}

/** `raw` in the order of `percBetaKeys` with the same `account` and `wallet`. */
export function percBetaRead(a: PercBetaPlace, slot: bigint, got: readonly PercBetaRaw[], account?: string | null, wallet?: string | null): PercBetaRead {
  const spec = percBetaSpec(a), engine = percBetaEngine(a), raw = got.map((r) => (r && r.owner === NOBODY.toBase58() ? null : r));
  const no = (why: string): PercBetaRead => ({ ok: false, why });
  if (raw.length !== percBetaKeys(a, account, wallet).length) return no("an incomplete answer");
  const is = (k: PublicKey, want: string) => k.toBase58() === want, core = new PublicKey(a.core);
  /** One part, or null when it is not there, belongs to another program, has another form or points somewhere else. */
  const part = <T>(i: number, owner: string, parse: (d: Uint8Array, owner: string) => T, right: (x: T) => boolean): T | null => { try { const v = raw[i]; if (v?.owner !== owner) return null; const x = parse(v.data, owner); return right(x) ? x : null; } catch { return null; } };
  try {
    const vaultKey = percBetaKeys(a)[6]!, dex = part(0, a.core, parseDex, (x) => is(x.quoteMint, PERC_BETA_USDC) && is(x.vaultPda, vaultKey)), vault = tokens(raw[6]!, vaultKey);
    if (!dex || vault === null) return no("the exchange or its vault is not where it should be");
    let at = 7, mine: Portfolio | null = null, purse: bigint | null = null, noPurse = false;
    if (wallet) { const t = raw[at++]!; purse = t ? tokens(t, wallet) : 0n; noPurse = !t; if (purse === null) return no("the wallet's USDC account could not be read"); }
    if (account) {
      const p = raw[at++]!;
      if (p) {
        if (p.owner !== a.core) return no("that is not a trading account");
        mine = parsePortfolio(p.data, a.core);
        if (!is(mine.dex, a.dex) || (wallet && !is(mine.owner, wallet))) return no("that trading account belongs to somebody else or to another exchange");
      }
    }
    const adapter = new PublicKey(a.adapter), authority = priceAuthorityOf(new PublicKey(a.adapterProgram), adapter), market = part(1, a.core, parseMarket, (x) => is(x.dex, a.dex) && x.oracleAuth.equals(authority));
    // The engine lets a market go only when nobody has a position in it. With a position, a market that is not there is a wrong answer.
    if (!market && (raw[1] || mine?.legs.some((l) => is(l.market, a.market)))) return no("the market is not where it should be");
    const link = part(2, a.adapterProgram, parseAdapter, (x) => is(x.percProg, core.toBase58()) && is(x.market, a.market) && is(x.feedAccount, a.feed));
    const coin = link && spec.mint !== null ? part(3, a.poolOracle, parseCoinFeed, (x) => is(x.pool, spec.orcaPool) && x.lot === 0n) : null, feed = spec.mint !== null ? coin : link && part(3, a.poolOracle, parsePoolFeed, () => true);
    const rules = part(4, a.propAmm, parsePropAmm, (x) => is(x.adapterProg, a.adapterProgram) && is(x.adapter0, a.adapter) && x.allowedCount === 1 && x.market0 === market?.marketId), pool = rules && part(5, a.core, parsePortfolio, (x) => is(x.dex, a.dex) && is(x.matcherCtx, a.poolRules));
    const unlike = (name: string, got: Record<string, unknown>, want: Record<string, unknown>) => Object.entries(want).filter(([k, v]) => (got[k] instanceof PublicKey ? (got[k] as PublicKey).toBase58() : got[k]) !== v).map(([k]) => `${name} ${k}`), nobody = NOBODY.toBase58();
    const other = [
      ...unlike("exchange", dex, { decimals: 6, allowFreeze: 1 }),
      ...(market ? unlike("market", market, { ...spec.terms.market, marketId: PERC_BETA_FIRST, rewardRecipient: a.rewardRecipient, rentTo: a.rentTo, insuranceAuth: nobody, bufferAuth: nobody, ...("minBufferBps" in engine.market ? { minBufferBps: 10_000n } : {}) }) : ["market"]), // only later engines have it: what the buffer's key cannot take
      ...(link && feed ? unlike("price link", link, { ...spec.terms.adapter, dex: a.dex, marketId: PERC_BETA_FIRST, feedOwner: a.poolOracle, feedType: 0, quoteFeedType: 0, flags: 0, feedId: nobody, quoteFeed: nobody, quoteFeedOwner: nobody, quoteFeedId: nobody, ewmaAlphaBps: 0n, ewmaMaxDevBps: 0n }) : ["price"]),
      ...(coin ? unlike("price feed", coin, { floor: spec.floor }) : []),
    ], differs = [...other, ...(rules && pool ? unlike("pool", rules, spec.terms.pool) : ["pool"])];
    return { ok: true, reading: { spec, slot, market: market ?? ({ ...empty(engine.market), status: STATUS.resolved } as unknown as Market), feed: feed ?? NO_FEED, rules: pool ? rules : ({ ...empty(engine.propAmm), paused: 1 } as unknown as PercBetaReading["rules"]), pool: pool ?? NO_POOL, vault, account: mine, wallet: purse, noPurse, differs, other, raw: got } };
  } catch { return no("an account has another form"); }
}

// ---- what the numbers mean ----

export type PercBetaPosition = { long: boolean; /** Contracts, in millionths of the coin. */ size: bigint; units: bigint; place: number; waiting: bigint };
/** The account's position in our market, or null. `size` can be 0 while the engine still keeps the entry. */
export function percBetaPosition(p: Portfolio | null, m: Market, market: string): PercBetaPosition | null {
  const leg = p?.legs.find((l) => l.market.toBase58() === market);
  return leg ? { long: leg.side === 1, size: contractsOf(leg, m), units: leg.rawBasis, place: leg.place, waiting: leg.posPnl } : null;
}
/** Long is plus, short is minus. */
export const percBetaSigned = (p: PercBetaPosition | null): bigint => (!p ? 0n : p.long ? p.size : -p.size);
/** Markets that are not ours in which this account holds something. */
export const percBetaForeign = (p: Portfolio | null, market: string): string[] => (p?.legs ?? []).map((l) => l.market.toBase58()).filter((m) => m !== market);
/** Everything the engine's books say this account has, gains that still wait included. As of its last settlement. */
export const percBetaEquity = (p: Portfolio | null): bigint => (p ? moneyOf(p) + p.legs.reduce((s, l) => s + l.posPnl, 0n) : 0n);
export const percBetaValue = (size: bigint, price: bigint): bigint => (size * price) / 1_000_000n;

/** The market's price after the update inside an order: one step of at most 1% toward the feed. */
export function percBetaNextMark(r: PercBetaReading): bigint {
  const { markPrice: mark, maxMoveBps } = r.market, feed = r.feed.price, step = (mark * maxMoveBps) / 10_000n;
  if (mark === 0n || feed === 0n) return feed || mark;
  return feed > mark + step ? mark + step : feed < mark - step ? mark - step : feed;
}
/** What the pool should ask or pay now. An estimate: the practice run says what really happens, and the limit price binds. */
export function percBetaQuote(r: PercBetaReading, buys: boolean): bigint {
  if (r.market.markPrice === 0n || r.feed.price === 0n) return 0n;
  const mark = percBetaNextMark(r), feed = r.feed.price, age = r.slot > r.feed.publishSlot ? r.slot - r.feed.publishSlot : 0n;
  // The pool asks a little more for each slot of the price's age, and counts from the older of the oracle's two looks.
  const spread = (mark * (100n * r.rules.halfSpreadBps + r.rules.staleCentiBps * age)) / 1_000_000n;
  const quote = buys ? (mark > feed ? mark : feed) + spread : (mark < feed ? mark : feed) - spread;
  // So old that the pool would pay nothing, or an answer with a slot that cannot be: there is no price.
  return quote > 0n && age < 10_000_000n ? quote : 0n;
}
/** What an order may still add on one side for somebody without a position, by the market's cap: the pool's own side counts too. */
export function percBetaRoom(r: PercBetaReading, market: string, buys: boolean): bigint {
  const { oiLong, oiShort, maxOi } = r.market, pool = percBetaSigned(percBetaPosition(r.pool, r.market, market));
  const closes = buys ? (pool > 0n ? pool : 0n) : pool < 0n ? -pool : 0n, mine = maxOi - (buys ? oiLong : oiShort) + closes, theirs = maxOi - (buys ? oiShort : oiLong) + closes;
  const least = mine < theirs ? mine : theirs;
  return least > 0n ? least : 0n;
}
/** Contracts for this many dollars at the price of the order: rounded down, but never below the smallest order because of the rounding. */
export function percBetaUnits(r: PercBetaReading, dollars: bigint): bigint {
  const price = percBetaNextMark(r), least = r.spec.limits.orderLeastUsdc, units = price > 0n ? (dollars * 1_000_000n) / price : 0n;
  return dollars >= least && percBetaValue(units, price) < least ? units + 1n : units;
}
/**
 * The largest opening order on one side that every limit leaves room for, in dollars, down to a whole cent. An estimate with a
 * little to spare, because the order's own cost makes the money less: the practice run decides. `p` and `m`: the account and
 * the market as they are after a settlement now.
 */
export function percBetaMostOrder(r: PercBetaReading, market: string, buys: boolean, p: Portfolio | null = r.account, m: Market = r.market): bigint {
  const L = r.spec.limits, price = percBetaNextMark(r), money = percBetaEquity(p), was = percBetaSigned(percBetaPosition(p, m, market)), has = percBetaValue(was < 0n ? -was : was, price), against = buys ? was < 0n : was > 0n;
  if (price === 0n || money <= 0n) return 0n;
  // What one dollar of the order costs, in millionths: the fee, the pool's distance from the market's price, and 0.1% for its next steps.
  const quote = percBetaQuote(r, buys), each = ((quote > price ? quote - price : price - quote) * 1_000_000n) / price + m.tradeFeeBps * 100n + 1000n, whole = 10_000_000n;
  const by = [(L.leverageTenths * money * 1_000_000n + (against ? has : -has) * whole) / (whole + L.leverageTenths * each), L.orderUsdc, percBetaValue(L.orderUnits, price), percBetaValue(percBetaRoom(r, market, buys), price) + (against ? has : 0n)].reduce((a, b) => (b < a ? b : a));
  return by > 0n ? by - (by % 10_000n) : 0n;
}
/**
 * What everybody has here together, for the limit on it: the trading accounts in this exchange without PERC's pool, each wallet counted with at most
 * what this site lets one wallet have. The accounts are counted and not the vault, because anybody can send USDC to the vault; and somebody who puts
 * a large sum into his own account past this site takes no more of the place than one who uses it.
 */
export function percBetaTraders(L: Pick<PercBetaSpec["limits"], "walletUsdc">, accounts: readonly { address: string; owner: string; money: bigint }[], pool: string): bigint {
  const of = new Map<string, bigint>();
  for (const x of accounts) if (x.address !== pool) of.set(x.owner, (of.get(x.owner) ?? 0n) + x.money);
  return [...of.values()].reduce((sum, v) => sum + (v < L.walletUsdc ? v : L.walletUsdc), 0n);
}
/** Every market that has to be named with these accounts, in the engine's order. */
export const percBetaMarkets = (r: PercBetaReading, a: PercBetaAddresses, ...ps: (Portfolio | null)[]): PublicKey[] =>
  marketsOf(ps.filter((p): p is Portfolio => p !== null), [{ market: new PublicKey(a.market), marketId: r.market.marketId }]);
export { percBetaTakeoverPrice } from "./perc-beta-preview";

// ---- may this be added? Asked by the page before building, and by the server before sending. ----

export type PercBetaGate = { view: PercBetaView; closeOnly: boolean; health: PercBetaHealth; /** What the depth guard says. Missing counts as "close only" in a market that has one. */ depth?: PercBetaDepth };
/** Why nothing that adds risk is allowed now, or null. */
export function percBetaRiskProblem(g: PercBetaGate, r: PercBetaReading, market: string): string | null {
  const W = PERC_BETA_WORDS, L = r.spec.limits;
  if (g.view === "hidden") return W.notOpen;
  if (g.view === "exit") return W.exitOnly;
  if (g.closeOnly) return W.closeOnly;
  if (r.differs.length) return W.terms;
  if (r.market.status !== STATUS.active) return W.windingDown;
  const thin = percBetaDepthProblem(r.spec, g.depth ?? null);
  if (thin) return thin;
  if (g.health.state !== "protected") return g.health.state === "unknown" ? W.unknown : W.unprotected;
  if (r.market.markPrice === 0n || r.slot - r.market.lastOracleSlot > L.priceSlots) return W.oldPrice;
  if (r.feed.price === 0n || r.slot - r.feed.last > L.lookSlots) return W.oldLook;
  if (percBetaForeign(r.account, market).length) return W.foreign;
  return null;
}
/** Why this opening order is over a limit, or null. `spare` widens the money limits by that many hundredths of a percent: the server allows for the price moving between the review and the sending. */
export function percBetaOrderProblem(r: PercBetaReading, market: string, o: { buys: boolean; qty: bigint }, spare = 0n): string | null {
  const L = r.spec.limits, value = percBetaValue(o.qty, percBetaNextMark(r)), most = (x: bigint) => (x * (10_000n + spare)) / 10_000n;
  if (o.qty <= 0n) return "Enter an amount above zero.";
  if (r.rules.paused !== 0) return percBetaPaused(r.spec);
  if (value < (L.orderLeastUsdc * (10_000n - spare)) / 10_000n) return `The smallest order here is ${L.orderLeastUsdc / 1_000_000n} dollars.`;
  if (o.qty > L.orderUnits || value > most(L.orderUsdc)) return `One order can be at most ${L.orderUsdc / 1_000_000n} dollars.`;
  if (!r.account) return "Deposit first: this wallet has no trading account in this market yet.";
  const was = percBetaSigned(percBetaPosition(r.account, r.market, market)), then = was + (o.buys ? o.qty : -o.qty), size = then < 0n ? -then : then;
  const adds = size - (was * then > 0n ? (was < 0n ? -was : was) : 0n), room = percBetaRoom(r, market, o.buys);
  if (adds > room) return room === 0n ? `There is no room left on the ${o.buys ? "long" : "short"} side. Somebody has to close first.` : `Only ${percBetaValue(room, percBetaNextMark(r)) / 1_000_000n} dollars of room are left on the ${o.buys ? "long" : "short"} side.`;
  return percBetaLeverageProblem(r.spec, size, percBetaNextMark(r), percBetaEquity(r.account), spare);
}
/** How far the two providers' prices may lie apart, and how much worse than the price one of them names an order's own limit may be (the 1% that the page gives it comes on top), in hundredths of a percent. In slots: how far two answers of the same moment can. */
const APART = 200n, WORSE = 300n, BESIDE = 150n;
const gap = (x: bigint, y: bigint) => (x > y ? x - y : y - x);
/** What two readings of the same market and account do not say alike, or null. Prices and their age move from one slot to the next; everything else is either the same or one of the two is wrong or behind. */
export type PercBetaUnlike = "account" | "wallet" | "market" | "price" | "slot";
export function percBetaUnlike(x: PercBetaReading, y: PercBetaReading, market: string): PercBetaUnlike | null {
  const far = (a: bigint, b: bigint) => a !== b && (a <= 0n || b <= 0n || gap(a, b) * 10_000n > (a < b ? a : b) * APART);
  const account = (r: PercBetaReading) => [r.account, percBetaSigned(percBetaPosition(r.account, r.market, market))], books = (r: PercBetaReading) => [r.market.status, r.market.oiLong, r.market.oiShort, r.rules.paused, r.differs, r.pool.legs.map((l) => [l.market, l.side, l.rawBasis])];
  if (percUnlike(account(x), account(y))) return "account";
  if (x.wallet !== y.wallet || x.noPurse !== y.noPurse) return "wallet";
  if (percUnlike(books(x), books(y))) return "market";
  if (far(x.market.markPrice, y.market.markPrice) || far(x.feed.price, y.feed.price) || gap(x.market.lastOracleSlot, y.market.lastOracleSlot) > BESIDE || gap(x.feed.last, y.feed.last) > BESIDE) return "price";
  return gap(x.slot, y.slot) > BESIDE ? "slot" : null;
}
/** Whether two amounts of money in an account can both be right for a position of this size, at the two prices of two moments. */
export const percBetaNear = (x: bigint, y: bigint, position: bigint, two: readonly Pick<PercBetaReading, "market">[]): boolean => { const d = x > y ? x - y : y - x, [p, q] = two.map((r) => percBetaValue(position < 0n ? -position : position, r.market.markPrice)) as [bigint, bigint]; return d <= 1n + (position === 0n ? 0n : (p > q ? p - q : q - p) + (p > q ? p : q) / 50n); };
/** Why this opening order is not made or sent, or null, by what both providers say. The order's own limit counts too: the page that made it may have been told something else than the server. */
export function percBetaOpenProblem(both: readonly PercBetaReading[], market: string, o: { buys: boolean; qty: bigint; limit: bigint }, spare = 0n): string | null {
  for (const r of both) {
    const quote = percBetaQuote(r, o.buys), why = percBetaOrderProblem(r, market, o, spare) ?? (quote <= 0n ? PERC_BETA_WORDS.oldPrice : (o.buys ? o.limit * 10_000n > quote * (10_000n + WORSE) : o.limit * 10_000n < quote * (10_000n - WORSE)) ? PERC_BETA_WORDS.moved : null);
    if (why) return why;
  }
  return null;
}
export function percBetaLeverageProblem(spec: PercBetaSpec, size: bigint, mark: bigint, equity: bigint, spare = 0n): string | null {
  const L = spec.limits;
  return percBetaValue(size, mark) * 10n * 10_000n > L.leverageTenths * equity * (10_000n + spare) ? `That is more than ${Number(L.leverageTenths) / 10} times the money in your trading account.` : null;
}
/** Why this deposit is over a limit, or null. `held`: the money in ALL of this wallet's trading accounts here. `all`: everybody's (`percBetaTraders`). Null: it could not be counted. */
export function percBetaDepositProblem(r: PercBetaReading, amount: bigint, held: bigint | null, all: bigint | null): string | null {
  const L = r.spec.limits, place = percBetaPlace(L, held, all), most = place?.most ?? 0n, said = `${percBetaUsd(most, most % 1_000_000n === 0n ? 0 : 2)}`;
  if (amount <= 0n) return "Enter an amount above zero.";
  if (!place) return "Your trading accounts could not be counted just now, so the deposit waits. Try again in a moment.";
  if (amount > most) return place.by === "own" ? `At most ${L.walletUsdc / 1_000_000n} USDC for each wallet. ${most > 0n ? `You can add ${said}.` : "You already have that much here."}`
    : most === 0n ? PERC_BETA_WORDS.full
      : place.by === "new" ? `The beta is almost full, and what is left is kept for wallets with little here. You can add ${said} USDC.` : `The beta is almost full: only ${said} USDC can still be added by everybody together.`;
  if (r.wallet !== null && r.wallet < amount) return "Your wallet does not hold that much USDC.";
  return null;
}
