/**
 * The Percolator engines (percolator-lean) that PERC's new markets run on, for PERC: one builder for each instruction, one parser for
 * each account, and PERC's pool oracle. Pure functions: no wallet, no network. Nothing here works with the programs
 * of PERC's earlier markets; those keep their own builders (`perp-trade-tx.ts` and its neighbours).
 *
 * PERC's own tests, which run the compiled programs in LiteSVM, compare every builder and parser with what those accepted and wrote. They are not in this repository.
 * What an instruction means and when it is refused: the pages of the engine in Percolator/Core/Audit.
 */
import { Buffer } from "buffer";
import { PublicKey, SystemProgram, SYSVAR_INSTRUCTIONS_PUBKEY, TransactionInstruction, type AccountMeta } from "@solana/web3.js";
import { engineOf, type Engine, type Field, type Kind } from "./perc-engine-table";

/** Sizes of the price programs' accounts. Those of the engine's own accounts: `engineAt(program).size`. */
export const SIZE = { poolFeed: 64, coinFeed: 112 } as const;
export const STATUS = { active: 0, windDown: 1, resolved: 2 } as const;
/** No key. As insurance or buffer key it means: nobody can take that money out; it goes to the fees at the end. */
export const NOBODY = SystemProgram.programId;
export const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const MAX_LEGS = 8, MAX_PASSED = 16, U64 = 0xffff_ffff_ffff_ffffn;

// ---- small parts ----

const w = (pubkey: PublicKey, isSigner = false): AccountMeta => ({ pubkey, isWritable: true, isSigner });
const r = (pubkey: PublicKey, isSigner = false): AccountMeta => ({ pubkey, isWritable: false, isSigner });
const ix = (programId: PublicKey, keys: AccountMeta[], data: Buffer) => new TransactionInstruction({ programId, keys, data });
function u64(v: bigint): Buffer {
  if (v < 0n || v > U64) throw new RangeError(`${v} does not fit in 64 bits.`);
  const b = Buffer.alloc(8); b.writeBigUInt64LE(v); return b;
}
const bytes = (...parts: (number | boolean | bigint | PublicKey)[]) => Buffer.concat(parts.map((p) =>
  typeof p === "bigint" ? u64(p) : p instanceof PublicKey ? p.toBuffer() : Buffer.from([Number(p)])));
function atMost<T>(list: readonly T[], max: number, least = 1): readonly T[] {
  if (list.length < least || list.length > max) throw new RangeError(`Expected ${least} to ${max} markets, got ${list.length}.`);
  return list;
}

// ---- addresses ----

/** The token account that holds all money of an exchange. */
export const vaultOf = (program: PublicKey, dex: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("dvlt"), dex.toBuffer()], program)[0];
/** The address that signs an adapter's prices. The market must be created with it as `oracleAuth`. */
export const priceAuthorityOf = (adapterProgram: PublicKey, adapter: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("orac"), adapter.toBuffer()], adapterProgram)[0];

// ---- Core ----

/** An exchange, its margin coin and its vault. `signer` owns `tokens`. */
export type Till = { program: PublicKey; dex: PublicKey; mint: PublicKey; vault: PublicKey };
type Pay = Till & { signer: PublicKey; tokens: PublicKey; amount: bigint };
export type Terms = {
  imBps: bigint; mmBps: bigint; liqFeeBps: bigint; tradeFeeBps: bigint; maxMoveBps: bigint; maxOi: bigint;
  /** Slots after the last price until anybody may start the wind-down. At most 1,512,000. */
  maxStaleness: bigint; minMm: bigint;
  /** Largest funding in 72,000 slots (4.3 hours at mainnet's 0.217 seconds a slot, not 8), and the slots after which a premium has faded (0: never). */
  fundingCapBps: bigint; fundingFadeSlots: bigint;
  maxFrontBps: bigint; /** Only some engines have it: the share of the open positions that the buffer's key cannot take out. */ minBufferBps?: bigint | undefined; rewardRecipient: PublicKey; insuranceAuth: PublicKey; bufferAuth: PublicKey; rentTo: PublicKey;
};
/** `price` 0 is the mark; `qty` 0 only passes the market. */
export type Order = { market: PublicKey; qty: bigint; price: bigint; buyerOnlyReduces: boolean; sellerOnlyReduces: boolean };
/** `limit` is the worst price that the taker accepts, never 0; `qty` 0 only passes the market. */
export type Ask = { market: PublicKey; buys: boolean; qty: bigint; limit: bigint; onlyReduces: boolean };

/** Those that every engine has. */
type Op = { [K in keyof Engine["ops"]]-?: undefined extends Engine["ops"][K] ? never : K }[keyof Engine["ops"]];
const pay = (op: Op, a: Pay, place: PublicKey, markets: readonly PublicKey[] = []) => ix(a.program,
  [r(a.dex), w(place), r(a.signer, true), w(a.tokens), r(a.mint), w(a.vault), r(TOKEN_PROGRAM), ...markets.map((m) => r(m))], bytes(engineAt(a.program).ops[op], a.amount));
const whole = (op: Op, a: { program: PublicKey; dex: PublicKey; portfolio: PublicKey; markets: readonly PublicKey[] }) =>
  ix(a.program, [r(a.dex), w(a.portfolio), ...atMost(a.markets, MAX_LEGS, 0).map((m) => w(m))], bytes(engineAt(a.program).ops[op]));
type AtMarket = { program: PublicKey; market: PublicKey };

/**
 * Lists of markets are always in ascending market NUMBER, and hold every market in which one of the portfolios has a
 * position (`marketsOf`). New accounts (`dex`, `market`, `portfolio`, `adapter`, `context`) are keypairs: they sign
 * once, in the transaction that creates them. A seeded address does not work for a portfolio any more.
 */
export const core = {
  /** Op 0. `allowFreeze` has to be true for USDC. */
  initDex: (a: Till & { payer: PublicKey; allowFreeze: boolean }) => ix(a.program,
    [w(a.dex, true), w(a.payer, true), r(a.mint), w(a.vault), r(TOKEN_PROGRAM), r(SystemProgram.programId)], bytes(engineAt(a.program).ops.initDex, a.allowFreeze)),
  /** Op 2. The rules never change. The market has no price until its adapter is cranked. */
  createMarket(a: AtMarket & { dex: PublicKey; mint: PublicKey; oracleAuth: PublicKey; terms: Terms }) {
    const t = a.terms;
    if (t.fundingCapBps > 1000n || t.fundingFadeSlots > 0xffffn) throw new RangeError("Funding cap or fade is too large.");
    const e = engineAt(a.program), data = Buffer.alloc(e.createMarketBytes), say: Record<string, bigint | PublicKey | undefined> = { ...t, fundingCfg: (t.fundingCapBps << 32n) | (t.fundingFadeSlots << 48n) };
    data[0] = e.ops.createMarket;
    for (const [name, [at]] of Object.entries(e.createMarket)) { const v = say[name]; if (v === undefined) throw new Error(`This engine wants ${name} for a new market.`); (typeof v === "bigint" ? u64(v) : v.toBuffer()).copy(data, at); }
    return ix(a.program, [w(a.dex), w(a.market, true), r(a.mint), r(a.oracleAuth)], data);
  },
  /** Op 5. */
  initPortfolio: (a: { program: PublicKey; dex: PublicKey; portfolio: PublicKey; owner: PublicKey }) =>
    ix(a.program, [r(a.dex), w(a.portfolio, true), r(a.owner, true)], bytes(engineAt(a.program).ops.initPortfolio)),
  /** Op 6. */
  deposit: (a: Pay & { portfolio: PublicKey }) => pay("depositCollateral", a, a.portfolio),
  /** Op 7. Refresh first; `openMarkets` are the markets of all positions. Refused while one of them has an old price. */
  withdraw: (a: Pay & { portfolio: PublicKey; openMarkets: readonly PublicKey[] }) => pay("withdrawCollateral", a, a.portfolio, atMost(a.openMarkets, MAX_LEGS, 0)),
  /** Op 8. */
  depositInsurance: (a: Pay & { market: PublicKey }) => pay("depositInsurance", a, a.market),
  /** Op 9, signed by the market's insurance key. */
  withdrawInsurance: (a: Pay & { market: PublicKey }) => pay("withdrawInsurance", a, a.market),
  /** Op 24. */
  depositBuffer: (a: Pay & { market: PublicKey }) => pay("depositBuffer", a, a.market),
  /** Op 25, signed by the market's buffer key. */
  withdrawBuffer: (a: Pay & { market: PublicKey }) => pay("withdrawBuffer", a, a.market),
  /** Op 21, signed by the market's fee recipient. Amount 0 takes all. */
  claimReward: (a: Pay & { market: PublicKey }) => pay("claimReward", a, a.market),
  /** Op 10: settles a whole portfolio at the newest prices. Anyone. Refused if a position is broke (`closeBroke`). */
  refresh: (a: { program: PublicKey; dex: PublicKey; portfolio: PublicKey; markets: readonly PublicKey[] }) => whole("refreshLeg", a),
  /** Op 12: closes the broke positions of a portfolio. Anyone, no fee. Op 12 of the old engine was something else. */
  closeBroke: (a: { program: PublicKey; dex: PublicKey; portfolio: PublicKey; markets: readonly PublicKey[] }) => whole("liquidate", a),
  /** Op 11: a trade that both sides sign. */
  trade: (a: { program: PublicKey; dex: PublicKey; buyer: PublicKey; buyerPortfolio: PublicKey; seller: PublicKey; sellerPortfolio: PublicKey; orders: readonly Order[] }) =>
    ix(a.program, [r(a.dex), w(a.buyerPortfolio), w(a.sellerPortfolio), r(a.buyer, true), r(a.seller, true), ...atMost(a.orders, MAX_PASSED).map((o) => w(o.market))],
      bytes(engineAt(a.program).ops.trade, ...a.orders.flatMap((o) => [o.buyerOnlyReduces, o.sellerOnlyReduces, o.qty, o.price]))),
  /** Op 13: in a wind-down, closes one refreshed position without a counterparty. Anyone. */
  clearPosition: (a: AtMarket & { portfolio: PublicKey }) => ix(a.program, [w(a.market), w(a.portfolio)], bytes(engineAt(a.program).ops.clearDeadLeg)),
  /** Op 14. Anyone, once the price is older than `maxStaleness`. There is no way back. */
  startWindDown: (a: AtMarket) => ix(a.program, [w(a.market)], bytes(engineAt(a.program).ops.startWindDown)),
  /** Op 15: takes over a position whose margin is too low, for a fee. Exactly one `qty` is not 0; ask for more than needed to take what is needed. */
  takeover(a: { program: PublicKey; dex: PublicKey; loserPortfolio: PublicKey; taker: PublicKey; takerPortfolio: PublicKey; asks: readonly { market: PublicKey; qty: bigint }[] }) {
    if (atMost(a.asks, MAX_PASSED).filter((x) => x.qty !== 0n).length !== 1) throw new RangeError("A takeover asks in exactly one market.");
    return ix(a.program, [r(a.dex), w(a.loserPortfolio), w(a.takerPortfolio), r(a.taker, true), ...a.asks.map((x) => w(x.market))], bytes(engineAt(a.program).ops.takeover, ...a.asks.map((x) => x.qty)));
  },
  /** Op 16: a market that winds down and has no position left. Anyone. */
  resolve: (a: AtMarket) => ix(a.program, [w(a.market)], bytes(engineAt(a.program).ops.resolveMarket)),
  /** Op 17: pays a waiting gain into its portfolio. Anyone. `place` is the leg's `place`. */
  claimResolved: (a: AtMarket & { portfolio: PublicKey; place: number }) => ix(a.program, [w(a.market), w(a.portfolio)], bytes(engineAt(a.program).ops.claimResolved, a.place)),
  /** Op 19: the owner closes an empty portfolio and gets its rent. */
  closePortfolio: (a: { program: PublicKey; portfolio: PublicKey; owner: PublicKey }) => ix(a.program, [w(a.portfolio), w(a.owner, true)], bytes(engineAt(a.program).ops.closeAccount)),
  /** Op 22: `context` may trade for this portfolio from now on; `NOBODY` ends it. */
  setMatcher: (a: { program: PublicKey; portfolio: PublicKey; owner: PublicKey; context: PublicKey }) => ix(a.program, [w(a.portfolio), r(a.owner, true), r(a.context)], bytes(engineAt(a.program).ops.setPortfolioMatcher)),
  /** Op 23: a trade against a pool; only the taker signs. The pool's portfolio has to be refreshed after the last price. */
  tradeWithMatcher(a: { program: PublicKey; dex: PublicKey; taker: PublicKey; takerPortfolio: PublicKey; makerPortfolio: PublicKey; matcherProgram: PublicKey; matcherContext: PublicKey; asks: readonly Ask[] }) {
    if (atMost(a.asks, MAX_PASSED).some((x) => x.qty !== 0n && x.limit === 0n)) throw new RangeError("An order needs a limit price.");
    return ix(a.program, [r(a.dex), w(a.takerPortfolio), r(a.taker, true), w(a.makerPortfolio), r(a.matcherProgram), w(a.matcherContext), r(SYSVAR_INSTRUCTIONS_PUBKEY), ...a.asks.map((x) => w(x.market))],
      bytes(engineAt(a.program).ops.tradeWithMatcher, ...a.asks.flatMap((x) => [x.onlyReduces, x.buys, x.qty, x.limit])));
  },
  /** Op 26: a resolved, empty market goes; its rent goes to the market's `rentTo`. Anyone. */
  closeMarket: (a: AtMarket & { rentTo: PublicKey }) => ix(a.program, [w(a.market), w(a.rentTo)], bytes(engineAt(a.program).ops.closeMarket)),
};

// ---- the price adapter ----

/** A price update is `record`, then `crank`, in the same slot. */
export const adapter = {
  /** Op 0 for a feed of PERC's own format, which the pool oracle, perc-feed and perc-metric all write. Since 01a93dd3 the data is one byte shorter: no after-hours price. */
  init: (a: { program: PublicKey; adapter: PublicKey; authority: PublicKey; core: PublicKey; market: PublicKey; feed: PublicKey; maxFeedAge: bigint; maxConfBps: bigint }) =>
    ix(a.program, [w(a.adapter, true), r(a.authority), r(a.core), r(a.market), r(a.feed)], Buffer.concat([bytes(0, 0, 0, 0, a.maxFeedAge, a.maxConfBps), Buffer.alloc(engineAt(a.program).adapter.movedAt ? 81 : 80)])),
  /** Op 2: writes down what the feed says now. Never refuses a price, only marks it as not usable. */
  record: (a: { program: PublicKey; adapter: PublicKey; feed: PublicKey }) => ix(a.program, [w(a.adapter), r(a.feed)], bytes(2, 0)),
  /** Op 1: hands the recorded price to the market. Error 300: the feed is old or too uncertain. */
  crank: (a: { program: PublicKey; adapter: PublicKey; market: PublicKey; authority: PublicKey; core: PublicKey }) =>
    ix(a.program, [r(a.adapter), w(a.market), r(a.authority), r(a.core)], bytes(1)),
};

/** PERC's pool oracle: one look at the pool. Anyone, and somebody has to at least every 63 slots. */
export const poolOracle = {
  look: (a: { program: PublicKey; feed: PublicKey; pool: PublicKey }) => ix(a.program, [w(a.feed), r(a.pool)], bytes(0)),
};

/** PERC's many-coin price program (`any-prices`): the same record and the same rhythm, for any coin. */
export const coinOracle = {
  /** Op 3: one look at an Orca pool against USDC. The program also reads the coin's mint, for its decimals. */
  look: (a: { program: PublicKey; feed: PublicKey; pool: PublicKey; mint: PublicKey }) => ix(a.program, [w(a.feed), r(a.pool), r(a.mint)], bytes(3)),
};

// ---- the PropAMM, a pool's prices ----

export type Quoting = { paused: boolean; halfSpreadBps: bigint; impactBps: bigint; maxFill: bigint; maxAge: bigint; maxConfBps: bigint; staleCentiBps: bigint };
export const propAmm = {
  /** Op 0. `markets` cannot change afterwards. */
  init(a: { program: PublicKey; context: PublicKey; owner: PublicKey; quoting: Quoting; adapterProgram: PublicKey; markets: readonly { marketId: bigint; adapter: PublicKey }[] }) {
    const q = a.quoting, list = atMost(a.markets, MAX_LEGS), all = [...Array(MAX_LEGS).keys()];
    return ix(a.program, [w(a.context, true), r(a.owner, true)], bytes(0, q.paused, list.length, 0, q.halfSpreadBps, q.impactBps, q.maxFill,
      ...all.map((i) => list[i]?.marketId ?? 0n), q.maxAge, q.maxConfBps, q.staleCentiBps, a.adapterProgram, ...all.map((i) => list[i]?.adapter ?? NOBODY)));
  },
  /** Op 1. `paused` stops every fill, also those that only close a trader's position. */
  update: (a: { program: PublicKey; context: PublicKey; owner: PublicKey; quoting: Quoting }) => ix(a.program, [w(a.context), r(a.owner, true)],
    bytes(1, a.quoting.paused, 0, 0, a.quoting.halfSpreadBps, a.quoting.impactBps, a.quoting.maxFill, a.quoting.maxAge, a.quoting.maxConfBps, a.quoting.staleCentiBps)),
  /** Op 3: the pool notes the real price from the adapter, after `record`. Anyone. `place` is the market's place in `markets`. */
  note: (a: { program: PublicKey; context: PublicKey; adapter: PublicKey; place: number }) => ix(a.program, [w(a.context), r(a.adapter)], bytes(3, a.place)),
};

// ---- accounts ----

type Of<F> = F extends readonly [number, infer K extends Kind] ? K extends "u64" ? bigint : K extends "key" ? PublicKey : number : never;
/** A field that only later engines have may be missing. */
type Read<L> = { [K in keyof L]: Of<L[K]> };
const keyAt = (d: Buffer, at: number) => new PublicKey(d.subarray(at, at + 32));
function read<L extends object>(d: Buffer, layout: L, base = 0): Read<L> {
  const one = ([at, kind]: Field) => kind === "key" ? keyAt(d, base + at) : kind === "u64" ? d.readBigUInt64LE(base + at)
    : kind === "u32" ? d.readUInt32LE(base + at) : kind === "u16" ? d.readUInt16LE(base + at) : d.readUInt8(base + at);
  return Object.fromEntries((Object.entries(layout) as [string, Field][]).map(([name, field]) => [name, one(field)])) as Read<L>;
}
/** Who owns an account: the program's address. Nothing here guesses an engine from an account's size: two engines have markets of one size. */
type Owner = PublicKey | string;
/** The engine that the program at this address runs (`runs` in the table's file says so; if nobody did, it is the first one). */
export function engineAt(owner: Owner): Engine {
  const at = typeof owner === "string" ? owner : owner?.toBase58?.();
  if (!at) throw new Error("Nobody said which program this account belongs to.");
  return engineOf(at);
}
/** Size and marker, for the engine of the program that owns the account. The CALLER checks that it really is the owner. */
function open(data: Uint8Array, size: number, marker: string): Buffer {
  const d = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (d.length !== size || d.subarray(0, 4).toString("latin1") !== marker) throw new Error(`Not a ${marker} account of this engine (${d.length} bytes).`);
  return d;
}
export const parseDex = (data: Uint8Array, owner: Owner) => { const e = engineAt(owner); return read(open(data, e.size.dex, "PDEX"), e.dex); };
export const parseMarket = (data: Uint8Array, owner: Owner) => { const e = engineAt(owner); return read(open(data, e.size.market, "MKTP"), e.market); };
export const parseAdapter = (data: Uint8Array, owner: Owner) => { const e = engineAt(owner); return read(open(data, e.size.adapter, "OADP"), e.adapter); };
export const parsePropAmm = (data: Uint8Array, owner: Owner) => { const e = engineAt(owner); const f = e.propAmm; return read(open(data, e.size.propAmm, "MRET"), { ...f, /** the first of the eight adapters, which stand behind their program */ adapter0: [f.adapterProg[0] + 32, "key"] as const }); };
export type Market = ReturnType<typeof parseMarket>;
export type Leg = Read<Engine["leg"]> & { place: number };
export type Portfolio = Read<Engine["portfolio"]> & { legs: Leg[] };
export function parsePortfolio(data: Uint8Array, owner: Owner): Portfolio {
  const e = engineAt(owner), d = open(data, e.size.portfolio, "PFLO"), start = e.size.portfolio - MAX_LEGS * e.size.leg;
  const legs = [...Array(MAX_LEGS).keys()].map((place) => ({ place, ...read(d, e.leg, start + place * e.size.leg) })).filter((l) => l.active !== 0);
  return { ...read(d, e.portfolio), legs };
}
/** PERC's pool oracle feed. `conf` of 2^64 - 1 and `publishSlot` 0 mean: no usable price yet. */
export function parsePoolFeed(data: Uint8Array) {
  const d = Buffer.from(data.buffer, data.byteOffset, data.byteLength), at = (i: number) => d.readBigUInt64LE(8 * i);
  if (d.length !== SIZE.poolFeed || (at(0) !== 0n && at(0) !== 0x44454546n)) throw new Error("Not a pool oracle feed.");
  return { price: at(1), conf: at(2), publishSlot: at(3), opened: at(4), last: at(5), lo: at(6), hi: at(7) };
}
/** A feed of the many-coin program: the same eight numbers, then which pool it reads, for how many coins (10^lot) its price is, and the least liquidity it takes a price from. None of them can change. */
export function parseCoinFeed(data: Uint8Array) {
  const d = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (d.length !== SIZE.coinFeed) throw new Error("Not a feed of the many-coin price program.");
  return { ...parsePoolFeed(d.subarray(0, SIZE.poolFeed)), pool: keyAt(d, 64), lot: d.readBigUInt64LE(96), floor: d.readBigUInt64LE(104) };
}

// ---- what the page needs to know ----

/** All markets in which one of the portfolios holds something, and those in `also`, in the order that Core wants. */
export function marketsOf(portfolios: readonly Portfolio[], also: readonly { market: PublicKey; marketId: bigint }[] = []): PublicKey[] {
  const all = new Map([...portfolios.flatMap((p) => p.legs), ...also].map((x) => [x.marketId, x.market]));
  return [...all].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, market]) => market);
}
/** The contracts that a position stands for now, rounded down: fewer than its units if its side was cut. */
export function contractsOf(leg: Pick<Leg, "side" | "rawBasis">, m: Pick<Market, "oiLong" | "oiShort" | "rawBasisLong" | "rawBasisShort">): bigint {
  const [oi, raw] = leg.side === 1 ? [m.oiLong, m.rawBasisLong] : [m.oiShort, m.rawBasisShort];
  return leg.side === 0 || leg.rawBasis === 0n ? 0n : raw <= oi ? leg.rawBasis : (leg.rawBasis * oi) / raw;
}
/** What the exchange owes this portfolio: free and locked money. Gains and losses since the last refresh are not in it. */
export const moneyOf = (p: Pick<Portfolio, "capital" | "totalLockedMm">) => p.capital + p.totalLockedMm;
/** Error codes that a user or a keeper meets. */
export const REFUSED: Readonly<Record<number, string>> = {
  100: "not an account of this engine", 101: "the market does not allow this in its present state", 102: "this key may not do that", 103: "a setting or amount is not allowed",
  104: "the price step is too large", 105: "the price is not old enough for a wind-down", 106: "the market's price is too old", 107: "not enough margin",
  108: "not enough free money", 109: "the same account twice", 110: "another market's account", 111: "another owner's account", 112: "another coin", 113: "another vault",
  114: "the market's cap on open positions", 116: "the position is healthy", 118: "the position still counts contracts", 119: "something is still open", 120: "another token program", 121: "no side",
  122: "a position is not up to date, or its market is missing or has an old price", 125: "no such position", 126: "this slot has its price already",
  127: "another exchange", 130: "too far from the mark", 200: "the pool is paused", 201: "the pool does not serve this market", 300: "the feed is old or too uncertain",
  302: "another feed", 303: "another engine", 304: "another feed format", 305: "another feed id",
  901: "another pool", 902: "the pool's account has a new form", 903: "no swap in the pool for too long", 904: "too little liquidity in the pool", 905: "a price out of range", 906: "a look from an older slot",
  907: "the price's pool is halted", 908: "the price's pool is not against USDC", 909: "the price feed's settings", 910: "another coin's mint",
};
