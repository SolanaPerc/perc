/**
 * The Swap page's rules: coins, amounts, prices, warnings and what an answer of the swap service means. Pure: no network, no
 * wallet. The swap itself is Jupiter's; what a transaction may do is decided apart, in `perc-swap-check.ts`. A figure that was
 * not read is null and is shown as not known.
 */
import { PERC_COIN_ADDRESS } from "./perc-coin";
import { PERC_MAINNET_USDC } from "./perc-mainnet";
import { PERC_SOL_MINT } from "./perp-network";

export const PERC_SWAP_V2 = "https://api.jup.ag/swap/v2", PERC_SWAP_COINS = "https://api.jup.ag/tokens/v2";
/** Only these two routes are asked for: the page can read, field by field, what their transactions do. */
const LEFT_OUT = "dflow,okx";
export const PERC_ROUTE_NAMES: Record<string, string> = { metis: "Metis", jupiterz: "JupiterZ" };

export type SwapCoin = {
  mint: string; symbol: string; name: string; decimals: number; icon: string | null;
  /** The coin list says it is the coin people mean. */ verified: boolean;
  /** Dollars for one coin. */ price: number | null; /** A fraction: 0.05 is 5 % up. */ change: number | null;
  volume: number | null; liquidity: number | null; holders: number | null; value: number | null;
  /** True when more can be made, false when not, null when not read. */ mintable: boolean | null; freezable: boolean | null;
  /** The share, 0 to 1, that the largest wallets hold. */ top: number | null; flagged: boolean;
  /** False while only the built-in name is known. */ read: boolean;
};

const ICONS = "https://static.datapi.jup.ag/token-icons/";
const seed = (mint: string, symbol: string, name: string, decimals: number, icon: string | null, verified = true): SwapCoin => ({ mint, symbol, name, decimals, icon: icon && `${ICONS}${icon}.webp`, verified, price: null, change: null, volume: null, liquidity: null, holders: null, value: null, mintable: null, freezable: null, top: null, flagged: false, read: false });
/** Known without asking, so the page and the picker open full. Their figures come with the first answer. */
export const SWAP_SEEDS: readonly SwapCoin[] = [
  seed(PERC_SOL_MINT, "SOL", "Solana", 9, null),
  seed(PERC_COIN_ADDRESS, "PERC", "PERC", 6, null, false),
  seed(PERC_MAINNET_USDC, "USDC", "USD Coin", 6, "6c4e5669d2a438653105399865445682e4a6cb51e19e1e61dc97578cd27bb9b2"),
  seed("Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", "USDT", "Tether", 6, "36574a5ee2cd469e059d070180985e59fbd57c82a54ea95763fab39973174100"),
  seed("JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", "JUP", "Jupiter", 6, "12254fdd34fa9a0ad62075bd3872df61e28584f9519fe00c744b71b514d4c3d7"),
  seed("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", "BONK", "Bonk", 5, "7461f749f396872bdba0559323970190e22056d87f08792ce597c00f3c23a6d0"),
  seed("EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", "WIF", "dogwifhat", 6, "485a5bf35f136e6a00400c38e1f9a40dd1289c98bbe52eed6da47378f065c4bc"),
  seed("J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", "JitoSOL", "Jito Staked SOL", 9, "86932ec91f48cf380c8b694112b68ec9c18528deecfb82b11a88dadd927c2c6e"),
];
export const SWAP_QUICK: readonly string[] = [PERC_SOL_MINT, PERC_MAINNET_USDC, PERC_COIN_ADDRESS, "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"];
const seeded = new Map(SWAP_SEEDS.map((c) => [c.mint, c]));
/** Whether a coin's decimals and warnings are known: it was read, or this page knows it by heart. Until then nobody pays with it or buys it. */
export const swapKnown = (c: SwapCoin): boolean => c.read || seeded.has(c.mint);
export const swapSeed = (mint: string): SwapCoin | null => seeded.get(mint) ?? null;
export const isPercCoin = (mint: string) => mint === PERC_COIN_ADDRESS;

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const swapAddress = (text: string | null | undefined): string | null => { const t = text?.trim() ?? ""; return ADDRESS.test(t) ? t : null; };
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const atLeast0 = (v: unknown): number | null => { const n = num(v); return n !== null && n >= 0 ? n : null; };
/** A figure within reason. A list that names a price of a trillion dollars, or more holders than people, has not named one. */
const upTo = (v: number | null, most: number): number | null => (v !== null && Math.abs(v) <= most ? v : null);
/** A coin's own words, as plain text: no control or direction marks, no letters without a shape and no towers of accents that could make a name read differently. */
const words = (v: unknown, most: number): string => (typeof v === "string" ? v.replace(/[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu, "").replace(/(\p{M})\p{M}+/gu, "$1").replace(/\s+/g, " ").trim().slice(0, most) : "");

/** One coin of the coin list, or null when it cannot be used. */
export function swapCoinRead(raw: unknown): SwapCoin | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== "object" || typeof r["id"] !== "string" || !ADDRESS.test(r["id"])) return null;
  const decimals = r["decimals"];
  if (typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) return null;
  const known = seeded.get(r["id"]), day = (r["stats24h"] ?? {}) as Record<string, unknown>, audit = (r["audit"] ?? {}) as Record<string, unknown>;
  const price = upTo(num(r["usdPrice"]), 1e12), change = num(day["priceChange"]), buy = upTo(atLeast0(day["buyVolume"]), 1e13), sell = upTo(atLeast0(day["sellVolume"]), 1e13), top = atLeast0(audit["topHoldersPercentage"]);
  const symbol = known?.symbol ?? words(r["symbol"], 14), name = known?.name ?? words(r["name"], 40), icon = typeof r["icon"] === "string" && r["icon"].startsWith(ICONS) ? r["icon"] : null;
  return {
    mint: r["id"], symbol: symbol || r["id"].slice(0, 4), name: name || symbol || "No name", decimals: known?.decimals ?? decimals, icon: icon ?? known?.icon ?? null, verified: r["isVerified"] === true,
    price: price !== null && price > 0 ? price : null, change: change === null ? null : change / 100, volume: buy === null && sell === null ? null : (buy ?? 0) + (sell ?? 0),
    liquidity: upTo(atLeast0(r["liquidity"]), 1e13), holders: upTo(atLeast0(r["holderCount"]), 1e10), value: upTo(atLeast0(r["mcap"]) ?? atLeast0(r["fdv"]), 1e14),
    mintable: audit["mintAuthorityDisabled"] !== true, freezable: audit["freezeAuthorityDisabled"] !== true, top: top === null ? null : top / 100, flagged: audit["isSus"] === true, read: true,
  };
}
export const swapCoinsRead = (raw: unknown): SwapCoin[] => { const seen = new Set<string>(); return (Array.isArray(raw) ? raw : []).map(swapCoinRead).filter((c): c is SwapCoin => !!c && !seen.has(c.mint) && !!seen.add(c.mint)); };

// ---------------------------------------------------------------- what is on the page's address
/** The coin an address in the link means: a full address, or the ticker of a coin this page knows by heart. Any other ticker names nothing, since anybody can give a coin any ticker. */
export function swapLinkCoin(word: string | undefined): string | null {
  if (!word) return null;
  const t = word.trim();
  return SWAP_SEEDS.find((c) => c.symbol.toLowerCase() === t.toLowerCase())?.mint ?? swapAddress(t);
}
/** The pair a link opens: SOL to PERC unless it says otherwise, and never a coin against itself. */
export function swapPair(from: string | undefined, to: string | undefined): { from: string; to: string } {
  const a = swapLinkCoin(from), b = swapLinkCoin(to);
  if (a && b && a !== b) return { from: a, to: b };
  if (b && !(a && a !== b)) return { from: b === PERC_SOL_MINT ? PERC_MAINNET_USDC : PERC_SOL_MINT, to: b };
  if (a) return { from: a, to: a === PERC_COIN_ADDRESS ? PERC_SOL_MINT : PERC_COIN_ADDRESS };
  return { from: PERC_SOL_MINT, to: PERC_COIN_ADDRESS };
}
/** How a coin is written in the page's address. */
export const swapWord = (mint: string): string => seeded.get(mint)?.symbol ?? mint;

// ---------------------------------------------------------------- amounts
/** What may stand in the amount field: digits and one point, never more places than the coin has. */
export function swapTyped(text: string, decimals: number): string | null {
  const t = text.replace(/\s/g, "").replace(/,/g, ".");
  if (t === "") return "";
  const m = /^(\d{0,20})(?:(\.)(\d*))?$/.exec(t);
  if (!m) return null;
  const whole = (m[1] ?? "").replace(/^0+(?=\d)/, "") || "0";
  return m[2] && decimals > 0 ? `${whole}.${(m[3] ?? "").slice(0, decimals)}` : whole;
}
export function swapUnits(text: string, decimals: number): bigint | null {
  const m = /^(\d{1,20})(?:\.(\d*))?$/.exec(text.trim()), part = m?.[2] ?? "";
  if (!m || part.length > decimals) return null;
  const units = BigInt(m[1]!) * 10n ** BigInt(decimals) + BigInt(part.padEnd(decimals, "0") || "0");
  return units > 0n && units < 1n << 64n ? units : null;
}
/** Every digit, without zeros at the end: for the field. */
export function swapExact(units: bigint, decimals: number): string {
  const base = 10n ** BigInt(decimals), part = (units % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return part && decimals ? `${units / base}.${part}` : (units / base).toString();
}
export const swapNumber = (units: bigint, decimals: number): number => Number(units) / 10 ** decimals;
/** An amount to read: as many places as matter, cut and never rounded up, so nobody is shown more than there is. */
export function swapAmount(units: bigint, decimals: number): string {
  const [whole, part = ""] = swapExact(units, decimals).split(".") as [string, string?];
  const zeros = /^0*/.exec(part)![0].length, places = whole.length > 6 ? 0 : whole.length > 2 ? 2 : whole !== "0" ? 4 : Math.min(part.length, zeros + 4), cut = part.slice(0, places).replace(/0+$/, "");
  const shown = BigInt(whole).toLocaleString("en-US");
  return cut ? `${shown}.${cut}` : units > 0n && whole === "0" ? `0.${part}` : shown;
}
/** Every digit there is, grouped to be read: for an amount that Solana told. */
export function swapFull(units: bigint, decimals: number): string { const [whole, part] = swapExact(units, decimals).split(".") as [string, string?], shown = BigInt(whole).toLocaleString("en-US"); return part ? `${shown}.${part}` : shown; }
/** A plain number for a rate, such as "607,412" or "0.00001646". */
export function swapRate(v: number): string {
  if (!(v > 0) || !Number.isFinite(v)) return "—";
  if (v >= 1000) return v.toLocaleString("en-US", { maximumFractionDigits: v >= 10_000 ? 0 : 2 });
  if (v >= 1) return v.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return v.toFixed(Math.min(14, 3 - Math.floor(Math.log10(v)))).replace(/0+$/, "").replace(/\.$/, "");
}
/** A price in dollars. */
export const swapPrice = (v: number | null): string => (v === null ? "—" : v < 1e-12 ? "under $0.000000000001" : v >= 1 ? `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: v >= 100 ? 2 : 4 })}` : `$${v.toFixed(Math.min(14, Math.max(2, 3 - Math.floor(Math.log10(v)))))}`);
/** What an amount is worth, in dollars. */
export const swapDollars = (v: number | null): string => (v === null ? "—" : v === 0 ? "$0.00" : v < 0.01 ? "under $0.01" : `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
/** A large figure in few letters: $11.9K, $670.7M. */
export const swapShort = (v: number | null, dollar = true): string => { if (v === null) return "—"; const s = v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}K` : v.toLocaleString("en-US", { maximumFractionDigits: 0 }); return dollar ? `$${s}` : s; };
export const swapMove = (v: number | null): string => (v === null ? "—" : v > 1000 ? "over +100,000%" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`);
export const swapWay = (v: number | null): "" | "pu-up" | "pu-down" => (v === null || Math.abs(v) < 0.00005 ? "" : v > 0 ? "pu-up" : "pu-down");

/** SOL that stays in the wallet when somebody swaps "Max": network fees and the small deposit for a new coin's place in the wallet. */
export const SWAP_KEEP_LAMPORTS = 10_000_000n;
/** The most that can be swapped from a balance. */
export const swapMost = (mint: string, held: bigint): bigint => (mint !== PERC_SOL_MINT ? held : held > SWAP_KEEP_LAMPORTS ? held - SWAP_KEEP_LAMPORTS : 0n);
/** A part of the balance, never above the most. */
export const swapPart = (mint: string, held: bigint, percent: number): bigint => { const most = swapMost(mint, held); if (percent >= 100) return most; const part = (held * BigInt(percent)) / 100n; return part < most ? part : most; };

// ---------------------------------------------------------------- warnings
export type SwapWarning = { bad: boolean; text: string };
const FEW_HOLDERS = 100, THIN = 10_000, MUCH = 0.5;
/** Letters of other alphabets, and digits, that look like a Latin capital. */
const ALIKE = new Map([..."АВЕКМНОРСТХУІЈЅԚԜΑΒΕΖΗΙΚΜΝΟΡΤΥΧ015"].map((c, i) => [c, "ABEKMHOPCTXYIJSQWABEZHIKMNOPTYXOIS"[i]!]));
/** A ticker as the eye reads it, so that a borrowed one is found whatever it is written with. */
const seenAs = (symbol: string): string => [...symbol.normalize("NFKD").replace(/\p{M}/gu, "").toUpperCase()].map((c) => ALIKE.get(c) ?? c).join("").replace(/[^\p{L}\p{N}]/gu, "");
/** What a visitor should know before they buy this coin, the worst first. Verified coins are told apart: their makers can be known companies that keep the right to freeze. */
export function swapWarnings(c: SwapCoin): SwapWarning[] {
  if (!c.read) return [];
  const out: SwapWarning[] = [], bad = (text: string) => out.push({ bad: true, text }), soft = (text: string) => out.push({ bad: false, text });
  if (c.flagged) bad("It was reported as suspicious.");
  if (!c.verified) {
    const twin = SWAP_SEEDS.find((s) => s.mint !== c.mint && seenAs(s.symbol) === seenAs(c.symbol));
    if (twin) bad(`It is not the ${twin.symbol} most people mean. It only has the same ticker.`);
    if (c.freezable) bad("Its maker can freeze it in your wallet. Then you cannot sell it.");
    if (c.mintable) bad("Its maker can create more of it at any time.");
  }
  if (c.holders !== null && c.holders < FEW_HOLDERS) bad(`Only ${c.holders} ${c.holders === 1 ? "wallet holds" : "wallets hold"} it.`);
  if (!c.verified && c.top !== null && c.top > MUCH) bad(`Its largest wallets hold ${Math.round(c.top * 100)}% of it.`);
  if (c.liquidity !== null && c.liquidity < THIN) (c.liquidity < THIN / 10 ? bad : soft)(`Only about ${swapShort(c.liquidity)} is in its pools, so its price jumps easily.`);
  if (!c.verified && !isPercCoin(c.mint)) soft("It is not verified. Check its address before you buy.");
  return out.sort((a, b) => Number(b.bad) - Number(a.bad));
}
export const swapDanger = (c: SwapCoin): boolean => swapWarnings(c).some((w) => w.bad);

/** What a coin's own account on Solana allows its maker to do, beyond the two rights of every coin. */
export type SwapMint = { decimals: number; mintable: boolean; freezable: boolean; /** Takes a share of every transfer. */ tax: number | null; /** Somebody can move or burn it out of any wallet. */ seize: boolean; /** Another program decides about every transfer. */ hook: boolean; /** Cannot be passed on. */ stuck: boolean; /** Every transfer can be stopped at once, or is stopped right now. */ pause: "can" | "now" | null; /** A new holder's coins are frozen until somebody opens them. */ shut: boolean; /** The maker may still raise the share of every transfer. */ raise: boolean; /** The maker may still name a program that decides about transfers. */ hookLater: boolean; /** One coin on Solana is one coin in a wallet. False for a coin whose amount wallets multiply, or that earns interest: such a coin is not swapped here. */ even: boolean };
const T22 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", T1 = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
/** Solana's own clock, an account that is read together with the coins. Null when these are not its bytes. */
export const SWAP_CLOCK = "SysvarC1ock11111111111111111111111111111111";
export const swapClockRead = (data: Uint8Array | null | undefined): number | null => (data?.length === 40 ? Number(new DataView(data.buffer, data.byteOffset, 40).getBigInt64(32, true)) : null);
/** A multiplier that starts within this time counts already: a swap can take that long. */
const SOON = 600;
/** Reads a coin's account. Null when the bytes are not a coin's. `clock` is Solana's time: a multiplier can be set to start later. Without it the old and the new one both have to be 1. */
export function swapMintRead(data: Uint8Array, owner: string, clock: number | null = null): SwapMint | null {
  if (data.length < 82 || data[45] !== 1 || (owner !== T1 && owner !== T22) || (owner === T1 && data.length !== 82)) return null;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength), out: SwapMint = { decimals: data[44]!, mintable: v.getUint32(0, true) === 1, freezable: v.getUint32(46, true) === 1, tax: null, seize: false, hook: false, stuck: false, pause: null, shut: false, raise: false, hookLater: false, even: true };
  if (data.length <= 166) return out;
  if (data[165] !== 1) return null;
  const some = (at: number) => data.subarray(at, at + 32).some((b) => b !== 0);
  for (let at = 166; at + 4 <= data.length;) {
    const kind = v.getUint16(at, true), size = v.getUint16(at + 2, true), body = at + 4;
    if (kind === 0) break;
    if (body + size > data.length) return null;
    if (kind === 1 && size >= 108) { const bps = Math.max(v.getUint16(body + 88, true), v.getUint16(body + 106, true)); if (bps > 0) out.tax = bps / 10_000; if (some(body)) out.raise = true; }
    // The state that new token accounts of this coin begin in: 2 is frozen.
    if (kind === 6 && size >= 1 && data[body] === 2) out.shut = true;
    if (kind === 9) out.stuck = true;
    // Interest: what a wallet shows grows by itself, away from what Solana counts.
    if (kind === 10) out.even = false;
    if (kind === 25) {
      if (size < 56) out.even = false;
      else { const old = v.getFloat64(body + 32, true), from = Number(v.getBigInt64(body + 40, true)), next = v.getFloat64(body + 48, true); if (clock !== null && clock >= from ? next !== 1 : old !== 1 || (next !== 1 && (clock === null || clock >= from - SOON))) out.even = false; }
    }
    if (kind === 12 && size >= 32 && some(body)) out.seize = true;
    if (kind === 14 && size >= 64 && some(body + 32)) out.hook = true;
    else if (kind === 14 && size >= 64 && some(body)) out.hookLater = true;
    // Who may pause every transfer, and whether they are paused. Paused with nobody left to end it is paused for good.
    if (kind === 26 && size >= 33) out.pause = data[body + 32] !== 0 ? "now" : some(body) ? "can" : null;
    at = body + size;
  }
  return out;
}
/** Why a coin whose amounts cannot be shown truly is not swapped here. */
export const swapUneven = (symbol: string): string => `${symbol} cannot be swapped here, because wallets show a different amount of it than Solana counts.`;
/** The same in words, for a coin that is not verified. A verified coin's maker is known, so only what already stops or costs every holder is told. */
export function swapMintWarnings(m: SwapMint | null, verified: boolean): SwapWarning[] {
  if (!m) return [];
  const out: SwapWarning[] = [];
  if (m.stuck) out.push({ bad: true, text: "It cannot be sent on or sold once you hold it." });
  if (m.pause === "now") out.push({ bad: true, text: "All transfers of it are paused right now. Nobody can sell it." });
  if (m.pause === "can" && !verified) out.push({ bad: true, text: "Its maker can pause all transfers. Then you cannot sell it." });
  if (m.shut) out.push({ bad: !verified, text: "It arrives frozen. You cannot sell it until its maker allows it." });
  if (m.seize && !verified) out.push({ bad: true, text: "Its maker can take it out of any wallet." });
  if (m.tax !== null) out.push({ bad: !verified || m.tax > 0.05, text: `It takes ${(m.tax * 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}% of every transfer.` });
  if (m.raise && !verified) out.push({ bad: true, text: "Its maker can raise the cut it takes of every transfer, up to all of it." });
  if (m.hook && !verified) out.push({ bad: true, text: "Its maker's own program decides who may sell it." });
  if (m.hookLater && !verified) out.push({ bad: true, text: "Its maker can add a program that decides who may sell it." });
  return out;
}

// ---------------------------------------------------------------- slippage
export type SwapSlip = "auto" | number;
/** In hundredths of a percent. */
export const SWAP_SLIP_LEAST = 1, SWAP_SLIP_MOST = 5_000, SWAP_SLIP_HIGH = 500, /** From here on it needs a tick, also when the service chose it. */ SWAP_SLIP_BAD = 1_000;
export const swapSlipRead = (text: string): number | null => { const m = /^\d{1,2}(?:[.,]\d{0,2})?$/.exec(text.trim()); if (!m) return null; const bps = Math.round(Number(text.replace(",", ".")) * 100); return bps >= SWAP_SLIP_LEAST && bps <= SWAP_SLIP_MOST ? bps : null; };
export const swapPercent = (bps: number): string => `${(bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

// ---------------------------------------------------------------- the swap service's answer
export type SwapWish = { from: string; to: string; amount: bigint; slip: SwapSlip; taker: string | null };
export function swapOrderPath(w: SwapWish): string {
  const q = new URLSearchParams({ inputMint: w.from, outputMint: w.to, amount: w.amount.toString(), excludeRouters: LEFT_OUT, maxSupportedTransactionVersion: "0" });
  if (w.taker) q.set("taker", w.taker);
  if (w.slip !== "auto") q.set("slippageBps", String(w.slip));
  return `/order?${q.toString()}`;
}
export type SwapOrder = {
  wish: SwapWish; /** Expected. */ out: bigint; /** The least that arrives, or the swap does not happen. */ least: bigint; slipBps: number;
  /** A fraction, negative when the visitor loses by it. Null when not told. */ impact: number | null; feeBps: number; feeMint: string | null;
  router: string; pools: string[]; inUsd: number | null; outUsd: number | null;
  /** Lamports the visitor pays Solana: the signature, the priority fee, and deposits for new places. */ network: bigint; rent: bigint; /** Somebody else pays the network. */ sponsored: boolean;
  requestId: string; /** Base64, or null when only a price was asked for or it could not be built. */ transaction: string | null; /** Why there is no transaction. */ refused: "funds" | "sol" | "small" | "other" | null;
  lastValid: number | null; /** Milliseconds; a market maker's price ends here. */ endsAt: number | null; at: number;
};
const whole = (v: unknown): bigint | null => (typeof v === "string" && /^\d{1,20}$/.test(v) ? BigInt(v) : null);
/** The answer as this page uses it, or null when it is not an answer to what was asked. */
export function swapOrderRead(raw: unknown, wish: SwapWish, now: number): SwapOrder | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== "object") return null;
  const out = whole(r["outAmount"]), least = whole(r["otherAmountThreshold"]), slip = num(r["slippageBps"]), router = r["router"], fee = num(r["feeBps"]), taker = wish.taker;
  if (r["inputMint"] !== wish.from || r["outputMint"] !== wish.to || r["swapMode"] !== "ExactIn" || whole(r["inAmount"]) !== wish.amount || typeof router !== "string" || !Object.hasOwn(PERC_ROUTE_NAMES, router) || typeof r["requestId"] !== "string") return null;
  if (out === null || least === null || out <= 0n || least <= 0n || least > out || slip === null || slip < 0 || slip > SWAP_SLIP_MOST || !Number.isInteger(slip) || fee === null || fee < 0 || fee > 10_000) return null;
  // The least has to be what the allowed slip makes of the expected amount; one unit of rounding is fine.
  if (least + 1n < (out * BigInt(10_000 - slip)) / 10_000n || (wish.slip !== "auto" && slip > wish.slip)) return null;
  const mine = (who: unknown, what: unknown) => (taker && who === taker ? BigInt(Math.max(0, Math.ceil(num(what) ?? 0))) : 0n), rent = mine(r["rentFeePayer"], r["rentFeeLamports"]);
  const plan = Array.isArray(r["routePlan"]) ? (r["routePlan"] as { swapInfo?: { label?: unknown } }[]) : [], pct = num(r["priceImpact"]), code = num(r["errorCode"]), tx = r["transaction"], last = Number(r["lastValidBlockHeight"]), ends = Number(r["expireAt"]);
  return {
    wish, out, least, slipBps: slip, impact: pct === null ? null : pct / 100, feeBps: fee, feeMint: typeof r["feeMint"] === "string" ? r["feeMint"] : null, router, pools: [...new Set(plan.map((p) => words(p?.swapInfo?.label, 30)).filter(Boolean))].slice(0, 6),
    inUsd: atLeast0(r["inUsdValue"]), outUsd: atLeast0(r["outUsdValue"]), network: mine(r["signatureFeePayer"], r["signatureFeeLamports"]) + mine(r["prioritizationFeePayer"], r["prioritizationFeeLamports"]) + rent, rent, sponsored: !!taker && typeof r["signatureFeePayer"] === "string" && r["signatureFeePayer"] !== taker,
    requestId: r["requestId"], transaction: taker && typeof tx === "string" && tx.length > 100 ? tx : null,
    refused: !taker || (typeof tx === "string" && tx.length > 100) ? null : router === "jupiterz" ? (code === 1 ? "funds" : "other") : code === 1 ? "funds" : code === 2 ? "sol" : code === 3 ? "small" : "other",
    lastValid: Number.isSafeInteger(last) && last > 0 ? last : null, endsAt: Number.isSafeInteger(ends) && ends > 0 ? ends * 1000 : null, at: now,
  };
}
/** Why there is no price, in the visitor's words. */
export function swapNoPrice(raw: unknown): string {
  const text = String((raw as { error?: unknown } | null)?.error ?? (raw as { errorMessage?: unknown } | null)?.errorMessage ?? "");
  if (/frozen/i.test(text)) return "This coin is frozen in your wallet, so it cannot be swapped.";
  if (/no route|failed to get quotes|not tradable|could not find any route/i.test(text)) return "There is no way to swap this pair at this amount right now.";
  if (/amount|minimum/i.test(text)) return "This amount is too small to swap.";
  return "No price for this pair right now. Try again in a moment.";
}
/** How much worse than the market this swap is, as a fraction above zero: the larger of the told impact and what the two dollar values say. Null when neither is known. */
export function swapLoss(o: Pick<SwapOrder, "impact" | "inUsd" | "outUsd">): number | null {
  const byImpact = o.impact === null ? null : Math.max(0, -o.impact), byValue = o.inUsd && o.outUsd !== null ? Math.max(0, 1 - o.outUsd / o.inUsd) : null;
  return byImpact === null ? byValue : byValue === null ? byImpact : Math.max(byImpact, byValue);
}
export const SWAP_LOSS_WARN = 0.02, SWAP_LOSS_BAD = 0.1;
/** SOL that a new order may cost more than the one on the page: the noise of the network's price. */
const COST_NOISE = 100_000n;
/** Whether a newer order asks more of the visitor than the one they looked at. Then it is shown first and needs a new press. */
export const swapWorse = (next: SwapOrder, shown: SwapOrder): boolean => next.least < shown.least || next.network > shown.network + COST_NOISE || (next.slipBps >= SWAP_SLIP_BAD && shown.slipBps < SWAP_SLIP_BAD) || ((swapLoss(next) ?? 0) >= SWAP_LOSS_BAD && (swapLoss(shown) ?? 0) < SWAP_LOSS_BAD) || (swapLoss(next) === null && swapLoss(shown) !== null);

/** A price this young is signed as it stands on the page; an older one is asked for again first. */
export const SWAP_FRESH_MS = 12_000;
export const swapFresh = (o: SwapOrder, now: number): boolean => now - o.at < SWAP_FRESH_MS && (o.endsAt === null || o.endsAt - now > 20_000);

/** What the service says about a transaction it was given. `known` is false when it may still arrive. */
export function swapSentRead(raw: unknown): { ok: boolean; signature: string | null; known: boolean; code: number | null; paid: bigint | null; got: bigint | null } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>, code = num(r["code"]), ok = r["status"] === "Success" && (code === 0 || code === null);
  const signature = typeof r["signature"] === "string" && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(r["signature"]) ? r["signature"] : null;
  // These say that it was never handed to Solana. Everything else, "did not land" above all, is asked of Solana itself.
  const never = !ok && !signature && code !== null && [-1, -2, -3, -1002, -1003, -1004, -2002, -2003, -2004].includes(code);
  return { ok, signature, known: ok || never, code, paid: whole(r["totalInputAmount"]), got: whole(r["totalOutputAmount"]) };
}

// ---------------------------------------------------------------- finding a coin
export type SwapHeld = Record<string, string>;
/** The coins of a list that match what was typed: by ticker first, then by name, or by the whole address. */
export function swapFind(coins: readonly SwapCoin[], text: string): SwapCoin[] {
  const t = text.trim().replace(/^\$/, "").toLowerCase();
  if (!t) return [...coins];
  const rank = (c: SwapCoin) => { const s = c.symbol.replace(/^\$/, "").toLowerCase(), n = c.name.toLowerCase(); return c.mint.toLowerCase() === t ? 0 : s === t ? 1 : s.startsWith(t) ? 2 : n.startsWith(t) ? 3 : n.includes(t) || s.includes(t) ? 4 : 9; };
  return coins.map((c, i) => ({ c, i, r: rank(c) })).filter((x) => x.r < 9).sort((a, b) => a.r - b.r || Number(b.c.verified || isPercCoin(b.c.mint)) - Number(a.c.verified || isPercCoin(a.c.mint)) || a.i - b.i).map((x) => x.c);
}
/** The wallet's coins, the most valuable first; those without a price come after, by name. */
export function swapOwn(held: SwapHeld, coins: Record<string, SwapCoin>): { coin: SwapCoin; units: bigint; usd: number | null }[] {
  return Object.entries(held).flatMap(([mint, u]) => { const coin = coins[mint], units = BigInt(u); return coin && units > 0n ? [{ coin, units, usd: coin.price === null ? null : coin.price * swapNumber(units, coin.decimals) }] : []; })
    .sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1) || a.coin.symbol.localeCompare(b.coin.symbol));
}

// ---------------------------------------------------------------- what this device saw last
export const SWAP_MEMORY_KEY = "perc-swap-last-v1", SWAP_MEMORY_HOURS = 24;
export type SwapMemory = { at: number; coins: SwapCoin[]; top: string[]; lines: Record<string, [number, number][]> };
type Store = Pick<Storage, "getItem" | "setItem">;
const coinOk = (c: unknown): c is SwapCoin => { const x = c as SwapCoin | null; return !!x && typeof x === "object" && typeof x.mint === "string" && ADDRESS.test(x.mint) && typeof x.symbol === "string" && typeof x.name === "string" && Number.isInteger(x.decimals) && (x.icon === null || (typeof x.icon === "string" && x.icon.startsWith(ICONS))) && [x.price, x.change, x.volume, x.liquidity, x.holders, x.value, x.top].every((v) => v === null || (typeof v === "number" && Number.isFinite(v))); };
export function swapRemembered(store: Store, now: number): SwapMemory | null {
  try {
    const m = JSON.parse(store.getItem(SWAP_MEMORY_KEY) ?? "null") as SwapMemory | null;
    if (!m || typeof m.at !== "number" || m.at > now + 300_000 || now - m.at > SWAP_MEMORY_HOURS * 3_600_000 || !Array.isArray(m.coins) || !Array.isArray(m.top)) return null;
    const lines = Object.fromEntries(Object.entries(m.lines ?? {}).filter(([, l]) => Array.isArray(l) && l.length > 1 && l.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[1] > 0)));
    return { at: m.at, coins: m.coins.filter(coinOk), top: m.top.filter((x) => typeof x === "string"), lines };
  } catch { return null; }
}
export function swapRemember(store: Store, m: SwapMemory): void { try { store.setItem(SWAP_MEMORY_KEY, JSON.stringify(m)); } catch { /* storage refused or full */ } }
