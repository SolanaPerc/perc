/**
 * PERC trading: the rules of a tradable market, its liquidity pool and an order. Pure: no Solana library, no network.
 * Account layouts are the Percolator engine's (`programs/pumpfolio-perps/client/lean`), checked against its own
 * parsers in `src/test/perp-trade.test.ts`. Transactions are built in `perp-trade-tx.ts`.
 */
import { PERC_NET, percMargin, percPoolParts } from "./perp-network";

export const PERC_ADAPTER: string = PERC_NET.adapter;
export const PERC_MATCHER: string = PERC_NET.matcher;
/** The one coin every tradable market is margined in: USDC on mainnet, the faucet's worthless test coin on devnet (hence the name). */
export const PERC_TEST_COIN: string = PERC_NET.coin;
export const PERC_TEST_COIN_AUTHORITY = "J8KDjWMpmgodXjxRMwPt73z7yYNzmzubp7o3EyyHhUbf";
export const PERC_COIN: string = PERC_NET.coinName;
export const PERC_PORTFOLIO_SIZE = 976, PERC_ADAPTER_CFG_SIZE = 312, PERC_AMM_CTX_SIZE = 1856;
const UNIT = 1_000_000n;

/**
 * Coins with a Pyth price account on Solana (BTC, ETH and SOL at the same address on devnet and mainnet, read on both
 * 27 Dec 2026). These Pyth coins can be traded only while their account is fresh; custom-feed coin markets use their own slot-based check. JUP, JTO and PYTH were added after
 * `scripts/perc-mainnet/scan-feeds.ts` read about 70 top coins on mainnet: these were the ones whose price was under a
 * minute old. Most other top coins have no account or one that stopped months ago, and the site cannot refresh one.
 * Custom-feed coin markets are checked separately by their own price account.
 * BTC and ETH use the accounts of Pyth's second price program (Core Compatible, 28 Dec 2026): Pyth keeps those refreshed
 * for free, while the first program's BTC and ETH accounts went 6 to 15 minutes without an update. The engine reads the
 * account's contents and address, not which program owns it (`rehearse-pyth-compat.ts`, private chain). SOL and the
 * others stay on the first program's accounts, which the two live SOL markets are bound to.
 */
export const PERC_FEEDS = [
  { symbol: "BTC", name: "Bitcoin", feed: "APgzQGGdv2qCgBkX6aHVkrGePtBVDDg68GiqaM7rmtf5", feedId: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43" },
  { symbol: "ETH", name: "Ethereum", feed: "7odryi4WfoMFHtv2eubdMgP1pqQMmdiXSK1N2tqZ2nRH", feedId: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace" },
  { symbol: "SOL", name: "Solana", feed: "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE", feedId: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d" },
  { symbol: "JUP", name: "Jupiter", feed: "7dbob1psH1iZBS7qPsm3Kwbf5DzSXK8Jyg31CTgTnxH5", feedId: "0a0408d619e9380abad35060f9192039ed5042fa6f82301d0e48bb52be830996" },
  { symbol: "JTO", name: "Jito", feed: "7ajR2zA4MGMMTqRAVjghTKqPPn4kbrj3pYkAVRVwTGzP", feedId: "b43660a5f790c69354b0729a5ef9d50d68f1df92107540210b9cccba1f947cc2" },
  { symbol: "PYTH", name: "Pyth Network", feed: "8vjchtMuJNY4oFQdTi8yCe6mhCaNBFaUbktT482TpLPS", feedId: "0bbf28e9a841a1cc788f6a361b17ca072d0ea3098a1e5df1c3922d06719579ff" },
  // Gold: read by `scripts/perc-mainnet/scan-metals.ts` on 27 Dec 2026, 21 seconds old. Silver's account had stopped months earlier and copper has none, so neither is offered. The gold price pauses when its market is closed (weekends).
  { symbol: "XAU", name: "Gold", feed: "2uPQGpm8X4ZkxMHxrAW1QuhXcse1AHEgPih6Xp9NuEWW", feedId: "765d2ba906dbc32ca17cc11f5310a89e9ee1f6420508c63861f2f8ba4ee34bb2" },
] as const;
export type PercFeed = (typeof PERC_FEEDS)[number];
export const percFeed = (symbol: string): PercFeed | undefined => PERC_FEEDS.find((f) => f.symbol === symbol);

/** What the faucet hands out, in coin units. A launch needs the pool, the bad-debt buffer and the insurance. */
export const PERC_GRANT = { trader: 10_000n * UNIT, launch: 120_000n * UNIT } as const;
export type PercGrant = keyof typeof PERC_GRANT;
/** Pool sizes a launcher can pick, and what the default one puts behind its market. On mainnet it is the launcher's own USDC. */
export const PERC_POOL_SIZES: readonly bigint[] = PERC_NET.poolSizes;
export const PERC_POOL = percPoolParts(PERC_POOL_SIZES[Math.min(1, PERC_POOL_SIZES.length - 1)]!);
export const percIsPoolSize = (deposit: bigint) => PERC_POOL_SIZES.includes(deposit);
/** A price older than this (seconds) is refused by the market and by the pool. */
export const PERC_FEED_AGE = 120n, PERC_FEED_CONF_BPS = 100n;
/** True when a feed price published at `publishedAt` (seconds) is too old for the engine to trade on at `now`; an unread feed is not judged. */
export const percFeedPaused = (publishedAt: number | null, now: number): boolean => publishedAt !== null && now > 0 && now - publishedAt > Number(PERC_FEED_AGE);
/** How the pool quotes: 0.05% from the feed price each way, a little more as its position grows. Fixed at launch. */
export const PERC_AMM = { baseSpreadBps: 5n, reduceSpreadBps: 5n, maxSkewBps: 2n, impactBps: 5n, confMultBps: 10_000n, maxUtilBps: 20_000n } as const;
/** Slippage choices for an order, in hundredths of a percent. */
export const PERC_SLIPPAGE_BPS = [10, 50, 100] as const;

/**
 * The pool's size limits for a market. The engine lets a pool commit a tenth of its money as opening margin, so the
 * largest position it can hold is that tenth times the leverage; nine tenths of that is used, and one order may take
 * a quarter of it.
 */
export function percPoolCaps(price: bigint, imBps: bigint, deposit: bigint = PERC_POOL.deposit): { maxInvQty: bigint; maxFillQty: bigint } {
  if (price <= 0n || imBps <= 0n) throw new Error("The price and the margin must be above zero.");
  const notional = ((deposit / 10n) * 10_000n) / imBps, maxInvQty = (((notional * UNIT) / price) * 9n) / 10n;
  if (maxInvQty < 4n) throw new Error("The price is too high for the pool.");
  return { maxInvQty, maxFillQty: maxInvQty / 4n };
}

// ---------------------------------------------------------------- account bytes
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** 32 bytes as the address Solana shows for them. */
export function percBase58(bytes: Uint8Array): string {
  let n = 0n; for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = ""; while (n > 0n) { out = ALPHABET[Number(n % 58n)]! + out; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; out = "1" + out; }
  return out;
}
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const key = (b: Uint8Array, at: number) => percBase58(b.subarray(at, at + 32));
const MAGIC = { market: 0x50544b4d, portfolio: 0x4f4c4650, ctx: 0x5445524d, adapter: 0x5044414f };
const framed = (b: Uint8Array | null | undefined, size: number, magic: number): DataView | null => (b && b.length === size && view(b).getUint32(0, true) === magic ? view(b) : null);

export type PercLeg = { market: string; long: boolean; size: bigint; lockedMargin: bigint; unpaid: bigint };
export type PercPortfolio = { dex: string; owner: string; matcher: string; capital: bigint; lockedMargin: bigint; /** Sum of the open positions' initial margin; the vault program picks its account layout by whether this is zero. */ totalIm: bigint; legs: PercLeg[]; flatLegs: string[] };
/** A trading account's fields, or null when the bytes are not one. `legs` are open positions; `flatLegs` are closed ones still owed a payout. */
export function percReadPortfolio(bytes: Uint8Array | null | undefined): PercPortfolio | null {
  const v = framed(bytes, PERC_PORTFOLIO_SIZE, MAGIC.portfolio);
  if (!v || !bytes) return null;
  const legs: PercLeg[] = [], flatLegs: string[] = [];
  for (let i = 0; i < 8; i++) {
    const at = 144 + i * 104;
    if (v.getUint8(at) === 0) continue;
    const side = v.getUint8(at + 1), market = key(bytes, at + 16);
    if (side === 1 || side === 2) legs.push({ market, long: side === 1, size: v.getBigUint64(at + 48, true), lockedMargin: v.getBigUint64(at + 96, true), unpaid: v.getBigUint64(at + 64, true) });
    else if (v.getBigUint64(at + 64, true) > 0n) flatLegs.push(market);
  }
  return { dex: key(bytes, 24), owner: key(bytes, 56), matcher: key(bytes, 112), capital: v.getBigUint64(88, true), lockedMargin: v.getBigUint64(16, true), totalIm: v.getBigUint64(104, true), legs, flatLegs };
}
export type PercMarketBytes = { active: boolean; marketId: bigint; dex: string; oracleAuth: string; mark: bigint; imBps: bigint; mmBps: bigint; feeBps: bigint; minMargin: bigint; oiLong: bigint; oiShort: bigint; launcher: string };
/** The fields of a market that trading needs. `launcher` is the wallet that collects the market's trade fees. */
export function percReadMarket(bytes: Uint8Array | null | undefined): PercMarketBytes | null {
  const v = framed(bytes, 464, MAGIC.market);
  if (!v || !bytes) return null;
  const n = (at: number) => v.getBigUint64(at, true);
  return { active: v.getUint8(4) === 0, marketId: n(8), dex: key(bytes, 16), oracleAuth: key(bytes, 48), mark: n(80), imBps: n(128), mmBps: n(136), feeBps: n(152), minMargin: n(296), oiLong: n(208), oiShort: n(216), launcher: key(bytes, 312) };
}
export type PercPoolRules = { pool: string; dex: string; marketId: bigint; feed: string; maxInvQty: bigint; maxFillQty: bigint; lastPrice: bigint; lastQty: bigint };
/** A pool's quoting rules for its first market, with the price and size it last quoted. */
export function percReadPoolRules(bytes: Uint8Array | null | undefined): PercPoolRules | null {
  const v = framed(bytes, PERC_AMM_CTX_SIZE, MAGIC.ctx);
  if (!v || !bytes || v.getUint8(169) < 1) return null;
  return { pool: key(bytes, 80), dex: key(bytes, 112), marketId: v.getBigUint64(176, true), feed: key(bytes, 384 + 40), maxInvQty: v.getBigUint64(384 + 8, true), maxFillQty: v.getBigUint64(384 + 16, true), lastPrice: v.getBigUint64(16, true), lastQty: v.getBigUint64(24, true) };
}
/** A market's price link: which market it prices, which price account it reads, the kind of that account (1 is Pyth) and its flags. */
export function percReadPriceLink(bytes: Uint8Array | null | undefined): { market: string; feed: string; feedId: string; feedType: number; flags: number } | null {
  const v = framed(bytes, PERC_ADAPTER_CFG_SIZE, MAGIC.adapter);
  if (!v || !bytes) return null;
  return { market: key(bytes, 40), feed: key(bytes, 72), feedId: [...bytes.subarray(160, 192)].map((x) => x.toString(16).padStart(2, "0")).join(""), feedType: v.getUint8(5), flags: v.getUint8(7) };
}
/** A Pyth price account: the price in the engine's 6-decimal units and when it was published, or null. */
export function percReadFeed(bytes: Uint8Array | null | undefined): { price: bigint; publishedAt: number } | null {
  if (!bytes || bytes.length < 133) return null;
  const v = view(bytes), raw = v.getBigInt64(73, true), expo = v.getInt32(89, true);
  if (v.getBigUint64(0, true) !== 0xcdf47e9d6323f122n || v.getUint8(40) !== 1 || raw <= 0n || expo > 0 || expo < -18) return null;
  const n = -expo;
  return { price: n >= 6 ? raw / 10n ** BigInt(n - 6) : raw * 10n ** BigInt(6 - n), publishedAt: Number(v.getBigInt64(93, true)) };
}

// ---------------------------------------------------------------- orders
export type PercPosition = { long: boolean; size: bigint };
/**
 * What an order asks the pool for. An order against your own position only reduces it: the engine closes before it
 * opens, so a larger opposite order is cut to the position's size and the rest needs a second order.
 */
export function percOrder(long: boolean, size: bigint, position: PercPosition | null): { qty: bigint; reduces: boolean; cut: boolean } {
  if (position && position.long !== long) return { qty: size > position.size ? position.size : size, reduces: true, cut: size > position.size };
  return { qty: size, reduces: false, cut: false };
}
/** The worst price an order accepts: buys fill at or below it, sells at or above it. */
export function percWorstPrice(price: bigint, long: boolean, slippageBps: number): bigint {
  const s = BigInt(slippageBps);
  return long ? (price * (10_000n + s) + 9_999n) / 10_000n : (price * (10_000n - s)) / 10_000n;
}
/** The opening margin an order of this size needs at this price. */
export const percMarginFor = (qty: bigint, price: bigint, imBps: bigint, minMargin: bigint): bigint => {
  const need = (((qty * price + UNIT - 1n) / UNIT) * imBps + 9_999n) / 10_000n;
  return need > minMargin ? need : minMargin;
};
/** The order size that `margin` buys at `leverage` and this price: margin times leverage, divided by the price, rounded down. */
export function percSizeFor(margin: bigint, leverage: number, price: bigint): bigint {
  return margin <= 0n || price <= 0n || !Number.isInteger(leverage) || leverage < 1 ? 0n : (margin * BigInt(leverage) * UNIT) / price;
}
/** The leverages a trader can pick on a market: whole steps up to the market's own most. */
export function percLeverageChoices(max: number): number[] {
  const top = Math.max(1, Math.floor(max));
  return [...new Set([1, 2, 3, 4, 5, 10, 15, 20, 25, 50, top].filter((n) => n <= top))].sort((a, b) => a - b);
}
/** Why an order cannot be sent, or null. The engine has the last word; this only catches what is certain to fail. */
export function percOrderProblem(o: { qty: bigint; reduces: boolean; price: bigint; free: bigint; imBps: bigint; minMargin: bigint; maxFillQty: bigint }): string | null {
  if (o.qty <= 0n) return "Enter a size above zero.";
  if (o.price <= 0n) return "The market has no price yet.";
  if (o.reduces) return null;
  if (o.qty > o.maxFillQty) return `One order can be at most ${percQty(o.maxFillQty)}. Split it into smaller orders.`;
  const need = percMarginFor(o.qty, o.price, o.imBps, o.minMargin);
  if (need > o.free) return `This order needs ${percMoney(need)} ${PERC_COIN} of margin and your account has ${percMoney(o.free)} free. Deposit more or lower the size.`;
  return null;
}
/**
 * The price at which the account would fall to the liquidation margin, with only this position open, or null when no
 * positive price does. `equity` is the account's value at `mark`.
 */
export function percLiquidationPrice(p: { long: boolean; size: bigint; equity: bigint; mark: bigint; mmBps: bigint }): bigint | null {
  if (p.size <= 0n || p.mmBps >= 10_000n) return null;
  const value = p.size * p.mark, e = p.equity * UNIT;
  const price = p.long ? ((value - e) * 10_000n) / (p.size * (10_000n - p.mmBps)) : ((value + e) * 10_000n) / (p.size * (10_000n + p.mmBps));
  return price > 0n ? price : null;
}
/** A decimal size or amount typed by a visitor as 6-decimal units, or null when it is not a plain positive number. */
export function percParse(text: string): bigint | null {
  const m = /^(\d{1,12})(?:\.(\d{0,6}))?$/.exec(text.trim());
  if (!m) return null;
  const v = BigInt(m[1]!) * UNIT + BigInt((m[2] ?? "").padEnd(6, "0") || "0");
  return v > 0n ? v : null;
}
const trimmed = (v: bigint, places: number) => { const neg = v < 0n, a = neg ? -v : v, whole = a / UNIT, frac = (a % UNIT).toString().padStart(6, "0").slice(0, places).replace(/0+$/, ""); return `${neg ? "-" : ""}${whole.toLocaleString("en-US")}${frac ? `.${frac}` : ""}`; };
/** Coins with two decimals. */
export const percMoney = (v: bigint) => { const neg = v < 0n, a = neg ? -v : v; return `${neg ? "-" : ""}${(a / UNIT).toLocaleString("en-US")}.${((a % UNIT) / 10_000n).toString().padStart(2, "0")}`; };
/** Coins with two decimals, except an amount under a cent, which keeps its digits so that a real cost never reads as 0.00. */
export const percMoneyFine = (v: bigint) => (v !== 0n && v > -10_000n && v < 10_000n ? trimmed(v, 6) : percMoney(v));
/** A position size, up to six decimals. */
export const percQty = (v: bigint) => trimmed(v, 6);
/** A price at a precision fit for its size. */
export const percPrice = (v: bigint) => trimmed(v, v >= 1_000n * UNIT ? 1 : v >= UNIT ? 3 : 6);
/** The engine's refusal codes a trader can meet, in plain words. */
export function percRefusal(code: number): string {
  const known: Record<number, string> = {
    104: "The price moved further than the market allows in one step. Try again in a moment.",
    106: "The market's price is too old. Try again when the price feed updates.",
    107: "Your account does not have enough margin for this.",
    108: "Your account does not hold that much.",
    114: "The market has reached its size limit.",
    126: "The price was updated a moment ago. Try again in a few seconds.",
    130: "The price moved past your limit, so nothing was filled. Raise the slippage or try again.",
    300: "The price feed has not updated recently. Try again in a moment.",
    301: "The price feed is too uncertain right now. Try again in a moment.",
    600: "The pool is not taking new positions right now.",
    602: "The pool cannot hold a position that large. Lower the size.",
    603: "The pool cannot hold a position that large. Lower the size.",
    604: "The market’s own price is too far from the live price feed, so nothing was filled. It catches up by a small step with each price update; try again after that.",
    609: "The pool cannot hold a position that large. Lower the size.",
  };
  return known[code] ?? `The engine refused this (code ${code}). Nothing was sent.`;
}
/** The engine's refusal code inside a rehearsal or send error, or null. */
export function percRefusalCode(error: unknown): number | null {
  const text = typeof error === "string" ? error : JSON.stringify(error) ?? "";
  const hex = /custom program error: 0x([0-9a-f]+)/i.exec(text), dec = /"Custom":\s*(\d+)/.exec(text);
  return hex ? parseInt(hex[1]!, 16) : dec ? Number(dec[1]) : null;
}

// ---------------------------------------------------------------- listing a pool
export type PercChainAccount = { owner: string; data: Uint8Array } | null;
/** The highest trade fee of a market listed here, in hundredths of a percent. The engine itself allows up to 10%. */
export const PERC_MOST_FEE_BPS = 100n;
/**
 * Why a market's pool cannot be listed as tradable, or null. Everything is read from the accounts on chain: the
 * major market is priced only by the Pyth feed of its own ticker, or a custom market by its supplied custom feed; the pool belongs to the market's launcher, and the pool's
 * rules quote for that pool and that market from the same feed. `priceAuthority` and `pool` are derived by the caller
 * from `cfg` and from the launcher.
 */
// A price link with a second (quote) feed or a hybrid price (flag bits 1 and 8) is refused: the price would not be the ticker's feed alone.
export function percPoolProblem(p: { engine: string; market: string; dex: string; launcher: string; /** The key the market pays its fees to when that is not the launcher (a burn market). */ feesTo?: string; /** The pool account's owner when it is not the launcher: a shared vault's own address. */ poolOwner?: string; coin: string; symbol: string; cfg: string; rules: string; pool: string; priceAuthority: string;
  feed?: { symbol: string; feed: string; custom?: unknown };
  accounts: { market: PercChainAccount; cfg: PercChainAccount; rules: PercChainAccount; pool: PercChainAccount } }): string | null {
  const pyth = p.feed ? null : percFeed(p.symbol), feed = p.feed ?? pyth, a = p.accounts;
  if (!feed) return `${p.symbol} has no live price feed on ${PERC_NET.name}, so it cannot be traded.`;
  if (!percMargin(p.coin)) return `This market is not margined in a coin ${PERC_NET.name} markets here accept.`;
  const market = a.market?.owner === p.engine ? percReadMarket(a.market.data) : null;
  if (!market || market.dex !== p.dex || market.launcher !== (p.feesTo ?? p.launcher)) return `The market was not found on ${PERC_NET.name}.`;
  if (!market.active) return "This market is winding down or closed, so it takes no new positions.";
  if (market.feeBps > PERC_MOST_FEE_BPS) return "This market's trade fee is above 1%, the most a market listed here may charge.";
  const link = a.cfg?.owner === PERC_ADAPTER ? percReadPriceLink(a.cfg.data) : null;
  const feedOk = pyth ? link?.feedId === pyth.feedId && link.feedType === 1 : link?.feedType === 0;
  if (!link || link.market !== p.market || link.feed !== feed.feed || !feedOk || (link.flags & 9) !== 0 || market.oracleAuth !== p.priceAuthority) return `The market is not priced by the ${p.symbol} price feed.`;
  const rules = a.rules?.owner === PERC_MATCHER ? percReadPoolRules(a.rules.data) : null;
  if (!rules || rules.pool !== p.pool || rules.dex !== p.dex || rules.marketId !== market.marketId || rules.feed !== feed.feed) return "The pool's rules do not belong to this market.";
  const pool = a.pool?.owner === p.engine ? percReadPortfolio(a.pool.data) : null;
  if (!pool || pool.owner !== (p.poolOwner ?? p.launcher) || pool.dex !== p.dex || pool.matcher !== p.rules) return p.poolOwner ? "The vault's pool is not open to traders." : "The launcher's pool is not open to traders.";
  return null;
}

/**
 * Where the pool starts quoting each side from a feed price: the base spread above it for a buy, below it for a sell.
 * The engine widens this as the pool's own position grows, so these are the best prices, not a promise.
 */
export function percPoolQuote(feed: bigint, spreadBps: bigint): { buy: bigint; sell: bigint } {
  return { buy: feed + (feed * spreadBps + 9_999n) / 10_000n, sell: feed - (feed * spreadBps) / 10_000n };
}
