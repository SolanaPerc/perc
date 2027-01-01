// @vitest-environment node
import { describe, expect, it } from "vitest";
import { SWAP_SEEDS, swapAmount, swapCoinRead, swapDanger, swapDollars, swapExact, swapFind, swapFresh, swapLoss, swapMintRead, swapMintWarnings, swapMost, swapMove, swapNoPrice, swapOrderPath, swapOrderRead, swapOwn, swapPair, swapPart, swapPrice, swapRate, swapRemember, swapRemembered, swapSentRead, swapSlipRead, swapTyped, swapUnits, swapWarnings, swapWord } from "@/lib/perc-swap";
import { SwapBusy, SwapRefused, swapApi } from "@/lib/perc-swap-api";
import { SWAP_CASES, orderOf, swapCase } from "./perc-swap-kit";

const [SOL, PERC, USDC] = SWAP_SEEDS.map((c) => c.mint) as [string, string, string], OTHER = "CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH";
const coin = (x: Record<string, unknown> = {}) => swapCoinRead({ id: OTHER, symbol: "ABC", name: "Abc", decimals: 6, usdPrice: 2, holderCount: 5000, liquidity: 1e6, isVerified: false, audit: { mintAuthorityDisabled: true, freezeAuthorityDisabled: true, topHoldersPercentage: 12 }, stats24h: { priceChange: 4.5, buyVolume: 10, sellVolume: 5 }, ...x })!;

describe("the pair on the page's address", () => {
  it("opens SOL to PERC, takes tickers it knows and any address, and never a coin against itself", () => {
    expect(swapPair(undefined, undefined)).toEqual({ from: SOL, to: PERC }); expect(swapPair("SOL", OTHER)).toEqual({ from: SOL, to: OTHER }); expect(swapPair("usdc", "perc")).toEqual({ from: USDC, to: PERC });
    expect(swapPair("SOL", "SOL")).toEqual({ from: USDC, to: SOL }); expect(swapPair(undefined, "SOL")).toEqual({ from: USDC, to: SOL }); expect(swapPair("PERC", undefined)).toEqual({ from: PERC, to: SOL });
    expect(swapPair("NOTACOIN", "<script>")).toEqual({ from: SOL, to: PERC }); // a ticker that anybody could take names nothing
    expect(swapWord(OTHER)).toBe(OTHER); expect(swapPair(swapWord(USDC), swapWord(PERC))).toEqual({ from: USDC, to: PERC });
  });
});
describe("amounts", () => {
  it("are typed, counted and shown without ever showing more than there is", () => {
    expect(swapTyped("1,5", 9)).toBe("1.5"); expect(swapTyped("007", 9)).toBe("7"); expect(swapTyped(".5", 6)).toBe("0.5"); expect(swapTyped("1.23456789", 6)).toBe("1.234567"); expect(swapTyped("1e5", 6)).toBeNull(); expect(swapTyped("-1", 6)).toBeNull(); expect(swapTyped("3.", 0)).toBe("3");
    expect(swapUnits("1.5", 9)).toBe(1_500_000_000n); expect(swapUnits("0", 9)).toBeNull(); expect(swapUnits("99999999999999", 9)).toBeNull(); expect(swapUnits("0.1234567", 6)).toBeNull();
    expect(swapExact(1_500_000_000n, 9)).toBe("1.5"); expect(swapAmount(1_999_999n, 6)).toBe("1.9999"); expect(swapAmount(123n, 9)).toBe("0.000000123"); expect(swapAmount(5_251_280_123_456n, 6)).toBe("5,251,280"); expect(swapAmount(0n, 6)).toBe("0");
    expect(swapRate(561767.9)).toBe("561,768"); expect(swapRate(0.00000178)).toBe("0.00000178"); expect(swapPrice(0.0001048)).toBe("$0.0001048"); expect(swapPrice(null)).toBe("—"); expect(swapDollars(0.001)).toBe("under $0.01"); expect(swapMove(-0.0123)).toBe("−1.23%");
  });
  it("Max leaves SOL for the network, and all of any other coin goes", () => {
    expect(swapMost(SOL, 1_000_000_000n)).toBe(990_000_000n); expect(swapMost(SOL, 9_000_000n)).toBe(0n); expect(swapMost(USDC, 7n)).toBe(7n); expect(swapPart(SOL, 1_000_000_000n, 50)).toBe(500_000_000n); expect(swapPart(SOL, 12_000_000n, 75)).toBe(2_000_000n);
  });
  it("slippage of one's own stays within bounds", () => { expect(swapSlipRead("0,5")).toBe(50); expect(swapSlipRead("50")).toBe(5000); for (const t of ["0", "51", "x", "-1", "1.234"]) expect(swapSlipRead(t)).toBeNull(); });
});
describe("warnings", () => {
  it("name the rights a maker kept, few holders, thin pools and a borrowed ticker", () => {
    expect(swapWarnings(coin({ isVerified: true }))).toEqual([]); expect(swapWarnings(coin()).map((w) => w.bad)).toEqual([false]);
    const text = swapWarnings(coin({ symbol: "USDC", holderCount: 9, liquidity: 500, audit: { topHoldersPercentage: 80 } })).map((w) => w.text).join(" ");
    for (const part of ["not the USDC", "freeze it", "create more", "Only 9 wallets", "hold 80%", "$500"]) expect(text).toContain(part);
    expect(swapDanger(coin({ audit: { mintAuthorityDisabled: true, freezeAuthorityDisabled: false } }))).toBe(true); // a right that was not read as given up counts as kept
    expect(swapDanger(coin({ isVerified: true, audit: {} }))).toBe(false); expect(swapWarnings({ ...coin(), read: false })).toEqual([]);
  });
  it("read what a coin's own account allows", () => {
    const base = (len: number) => { const d = new Uint8Array(len); d[45] = 1; return d; }, T1 = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", T22 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
    expect(swapMintRead(base(82), T1)).toMatchObject({ mintable: false, tax: null }); expect(swapMintRead(base(81), T1)).toBeNull(); expect(swapMintRead(base(82), OTHER)).toBeNull();
    const d = base(166 + 4 + 108 + 4 + 32), v = new DataView(d.buffer); d[165] = 1; v.setUint16(166, 1, true); v.setUint16(168, 108, true); v.setUint16(170 + 106, 700, true); v.setUint16(278, 12, true); v.setUint16(280, 32, true); d[282] = 5;
    const m = swapMintRead(d, T22)!; expect(m).toMatchObject({ tax: 0.07, seize: true, hook: false }); expect(swapMintWarnings(m, false).map((w) => w.text).join(" ")).toMatch(/out of any wallet.*7% of every transfer/); expect(swapMintWarnings(null, false)).toEqual([]);
  });
  it("a coin's own words cannot turn the line around", () => { expect(coin({ symbol: "A\u202EBC", name: " x\u0000\ny " })).toMatchObject({ symbol: "ABC", name: "xy" }); expect(coin({ icon: "https://evil.example/x.png" }).icon).toBeNull(); expect(swapCoinRead({ id: "x" })).toBeNull(); });
});
describe("the answer of the swap service", () => {
  it("is taken for every recorded swap, and only as an answer to what was asked", () => {
    for (const c of SWAP_CASES) { const o = orderOf(c, 5); expect(o, c.name).toMatchObject({ at: 5, refused: null }); expect(o.least).toBeLessThanOrEqual(o.out); expect(o.transaction).toBe(c.order.transaction); }
    const c = swapCase("sol-perc"), o = orderOf(c), read = (x: object, wish = o.wish) => swapOrderRead({ ...c.order, ...x }, wish, 0);
    for (const x of [{ inputMint: OTHER }, { outputMint: OTHER }, { inAmount: "1" }, { router: "dflow" }, { router: "toString" }, { swapMode: "ExactOut" }, { otherAmountThreshold: "1" }, { slippageBps: 99999 }, { outAmount: "1.5" }, { requestId: null }]) expect(read(x), JSON.stringify(x)).toBeNull();
    expect(read({}, { ...o.wish, slip: 1 })).toBeNull(); // a wider slip than the visitor set
    expect(read({ transaction: "", errorCode: 1 })).toMatchObject({ transaction: null, refused: "funds" }); expect(orderOf(swapCase("sponsored"))).toMatchObject({ sponsored: true, network: 0n });
  });
  it("asks for the two routes it can read, in the old form of transactions, and sends no key", () => {
    const path = swapOrderPath({ from: SOL, to: PERC, amount: 5n, slip: 50, taker: OTHER }); expect(path).toContain("excludeRouters=dflow%2Cokx"); expect(path).toContain("maxSupportedTransactionVersion=0"); expect(path).toContain("slippageBps=50"); expect(path).not.toMatch(/key|referral/i);
    expect(swapOrderPath({ from: SOL, to: PERC, amount: 5n, slip: "auto", taker: null })).not.toMatch(/slippage|taker/);
  });
  it("says what a refusal means, how bad a price is and how long it holds", () => {
    expect(swapNoPrice({ error: "No routes found" })).toMatch(/no way to swap/); expect(swapNoPrice(null)).toMatch(/Try again/); expect(swapLoss({ impact: -0.02, inUsd: 100, outUsd: 95 })).toBeCloseTo(0.05); expect(swapLoss({ impact: 0.01, inUsd: 100, outUsd: 101 })).toBe(0); expect(swapLoss({ impact: null, inUsd: null, outUsd: null })).toBeNull();
    const o = orderOf(swapCase("sol-perc"), 1000); expect(swapFresh(o, 12_000)).toBe(true); expect(swapFresh(o, 13_001)).toBe(false); expect(swapFresh({ ...o, endsAt: 20_000 }, 2000)).toBe(false);
    expect(swapSentRead({ status: "Failed", code: -2003 })).toMatchObject({ ok: false, known: true }); for (const x of [{ status: "Failed", code: -1000 }, { status: "Failed", code: -2003, signature: "5".repeat(87) }, null, {}, "x"]) expect(swapSentRead(x).known).toBe(false);
  });
});
it("finds coins by ticker, name and address, and puts the wallet's most valuable first", () => {
  expect(swapFind(SWAP_SEEDS, "sol").map((c) => c.symbol).slice(0, 2)).toEqual(["SOL", "JitoSOL"].sort((a) => (a === "SOL" ? -1 : 1))); expect(swapFind(SWAP_SEEDS, USDC)[0]!.symbol).toBe("USDC"); expect(swapFind(SWAP_SEEDS, "zzz")).toEqual([]);
  const own = swapOwn({ [OTHER]: "3000000", [USDC]: "1", [PERC]: "0" }, { [OTHER]: coin(), [USDC]: { ...SWAP_SEEDS[2]!, price: 1 }, [PERC]: SWAP_SEEDS[1]! }); expect(own.map((o) => o.coin.mint)).toEqual([OTHER, USDC]); expect(own[0]!.usd).toBe(6);
});
it("remembers what was seen, for a day, and trusts nothing damaged", () => {
  const box = new Map<string, string>(), store = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) }, c = coin();
  swapRemember(store, { at: 100, coins: [c, { ...c, icon: "https://evil.example/x" }], top: [OTHER], lines: { a: [[1, 2], [2, 3]], b: [[1, 2]] } });
  expect(swapRemembered(store, 200)).toEqual({ at: 100, coins: [c], top: [OTHER], lines: { a: [[1, 2], [2, 3]] } }); expect(swapRemembered(store, 100 + 25 * 3_600_000)).toBeNull(); box.set("perc-swap-last-v1", "{"); expect(swapRemembered(store, 200)).toBeNull();
});

describe("asking politely", () => {
  const lab = (answer: (url: string) => { status?: number; headers?: Record<string, string>; body?: unknown }) => { let now = 1_000_000; const asked: { url: string; at: number }[] = []; const api = swapApi({ now: () => now, wait: async (ms) => { now += ms; }, fetch: (async (url: string) => { asked.push({ url, at: now }); now += 50; const a = answer(url); return new Response(JSON.stringify(a.body ?? []), { status: a.status ?? 200, headers: a.headers ?? {} }); }) as typeof fetch }); return { api, asked }; };
  it("never asks more than the limits allow, and keeps places for the price", async () => {
    const { api, asked } = lab(() => ({})); await Promise.all(Array.from({ length: 40 }, (_, i) => (i % 2 ? api.order(`/order?i=${i}`) : api.search(`c${i}`))));
    expect(asked).toHaveLength(40); for (const a of asked) { expect(asked.filter((b) => b.at >= a.at && b.at < a.at + 60_000).length).toBeLessThanOrEqual(26); expect(asked.filter((b) => b.url.includes("tokens") && b.at >= a.at && b.at < a.at + 10_000).length).toBeLessThanOrEqual(4); }
  });
  it("asks for the price first, drops what nobody waits for, and is quiet when told to", async () => {
    let first = true; const { api, asked } = lab(() => (first ? ((first = false), { status: 429, headers: { "x-ratelimit-reset": String((1_000_000 + 9_000) / 1000) } }) : {})), stop = new AbortController();
    const busy = api.list("toptraded").catch((e: unknown) => e), late = api.list("toptrending"), dead = api.search("x", stop.signal).catch((e: Error) => e.name), price = api.order("/order?a=1"); stop.abort();
    expect(await busy).toBeInstanceOf(SwapBusy); await price; await late; expect(await dead).toBe("AbortError"); expect(asked.map((a) => a.url.replace(/.*v2/, "").slice(0, 9))).toEqual(["/toptrade", "/order?a=", "/toptrend"]); expect(asked[1]!.at - asked[0]!.at).toBeGreaterThanOrEqual(8_500);
    const no = lab(() => ({ status: 400, body: { error: "No routes found" } })); await expect(no.api.order("/order")).rejects.toMatchObject({ status: 400, body: { error: "No routes found" } }); await expect(no.api.order("/order")).rejects.toBeInstanceOf(SwapRefused);
  });
});
