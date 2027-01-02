// Where a PERC-launched coin's fees go, and the launcher's first buy.
import { describe, expect, it } from "vitest";
import { PERC_FUEL_MIN_PERC, percFuelPercNext, percFuelPercProblem, percFuelSchema } from "@/lib/perc-fuel";
import { PERC_METEORA, PERC_METEORA_THRESHOLD, percMeteoraProblem, type PercMeteoraChain } from "@/lib/perc-meteora";
import { PERC_FIRST_BUY_LAMPORTS, PERC_FIRST_BUY_MAX_LAMPORTS, PERC_PUMP_PROGRAM, percFirstBuyProblem, percPriorityFee, percPumpBuyRead } from "@/lib/perc-pump";
import { PERC_MARGIN_PERC, PERC_NET } from "@/lib/perp-network";

const A = "7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB", B = "FRSMefEiyVicsqrnh2JMGDf2soivjknXgr9YQQCivaTh", MINT = "GcrUrYZ8Cjm9p2nycPAE8pNSjKJBPnYuWQX2WGB9Y9TE", CFG = "9QfR9TjhHZSGA9kb4CFVrseNWwgjgtVtB71ZF2wzHavx";
const chain = (over: Partial<PercMeteoraChain> = {}): PercMeteoraChain => ({ quoteMint: PERC_METEORA.quote, threshold: PERC_METEORA_THRESHOLD.toString(), poolCreator: A, feeClaimer: B, poolConfig: CFG, creatorTradingFeePercentage: 0, creatorLocked: 0, partnerLocked: 100, creatorLiquidity: 0, partnerLiquidity: 0, migratedPoolFeeBps: 100, ...over });
const base = { failed: false, signers: [A, MINT, CFG], payer: A, mint: MINT, config: CFG };

describe("Meteora coin fees go to the coin's own wallet", () => {
  it("lists a curve whose fees and locked position belong to the coin's wallet, and nothing else", () => {
    expect(percMeteoraProblem({ ...base, chain: chain(), feeWallet: B })).toBeNull();
    expect(percMeteoraProblem({ ...base, chain: chain({ feeClaimer: A }), feeWallet: B })).toMatch(/own wallet/);
    expect(percMeteoraProblem({ ...base, chain: chain({ creatorTradingFeePercentage: 100 }), feeWallet: B })).toMatch(/own wallet/);
    expect(percMeteoraProblem({ ...base, chain: chain({ partnerLocked: 0, creatorLocked: 100 }), feeWallet: B })).toMatch(/locked/);
    expect(percMeteoraProblem({ ...base, chain: chain({ feeClaimer: A }), feeWallet: A })).toMatch(/own wallet/); // the launcher's own wallet is not a coin wallet
    expect(percMeteoraProblem({ ...base, chain: chain() })).not.toBeNull(); // without a coin wallet only the old launcher-owned shape passes
  });
  it("takes only burn or a PERC-margined market as a Meteora coin's fee plan", () => {
    const market = { address: MINT, open: true, maxLeverage: 10, coin: PERC_MARGIN_PERC };
    expect(percFuelPercProblem({ kind: "burn" }, null, PERC_MARGIN_PERC)).toBeNull();
    expect(percFuelPercProblem({ kind: "market", market: MINT, long: true, leverage: 5 }, market, PERC_MARGIN_PERC)).toBeNull();
    expect(percFuelPercProblem({ kind: "market", market: MINT, long: true, leverage: 5 }, { ...market, coin: PERC_NET.coin }, PERC_MARGIN_PERC)).toMatch(/margined in PERC/);
    expect(percFuelPercProblem({ kind: "market", market: MINT, long: true, leverage: 20 }, market, PERC_MARGIN_PERC)).toMatch(/leverage/);
    expect(percFuelPercProblem({ kind: "market", market: MINT, long: true, leverage: 5 }, { ...market, open: false }, PERC_MARGIN_PERC)).toMatch(/open/);
    expect(percFuelPercProblem({ kind: "pool", leverage: 2 }, null, PERC_MARGIN_PERC)).not.toBeNull();
    expect(percFuelPercProblem(null, null, PERC_MARGIN_PERC)).not.toBeNull();
    expect(percFuelSchema.safeParse({ kind: "burn" }).success).toBe(true);
  });
  it("collects first, then burns everything, or deposits and opens the position; never anything else", () => {
    const s = { enabled: true, confirmed: true, unsettled: false, lamports: 20_000_000n, waiting: 0n, perc: 0n, marketOpen: true, deposited: 0n, locked: 0n };
    expect(percFuelPercNext({ ...s, kind: "burn", waiting: PERC_FUEL_MIN_PERC })).toEqual({ kind: "collect", units: PERC_FUEL_MIN_PERC });
    expect(percFuelPercNext({ ...s, kind: "burn", waiting: PERC_FUEL_MIN_PERC - 1n })).toBeNull();
    expect(percFuelPercNext({ ...s, kind: "burn", perc: 5n })).toEqual({ kind: "burn", units: 5n });
    expect(percFuelPercNext({ ...s, kind: "market", perc: PERC_FUEL_MIN_PERC })).toEqual({ kind: "deposit", units: PERC_FUEL_MIN_PERC });
    expect(percFuelPercNext({ ...s, kind: "market", perc: PERC_FUEL_MIN_PERC, marketOpen: false })).toBeNull();
    expect(percFuelPercNext({ ...s, kind: "market", deposited: PERC_FUEL_MIN_PERC, locked: 0n })).toEqual({ kind: "order", units: PERC_FUEL_MIN_PERC });
    expect(percFuelPercNext({ ...s, kind: "market", deposited: PERC_FUEL_MIN_PERC, locked: PERC_FUEL_MIN_PERC })).toBeNull();
    for (const off of [{ enabled: false }, { confirmed: false }, { unsettled: true }, { lamports: 0n }]) expect(percFuelPercNext({ ...s, kind: "burn", waiting: PERC_FUEL_MIN_PERC, ...off })).toBeNull();
  });
});

describe("the launcher's first buy", () => {
  const buy = (max: bigint, tokens = 353_134_727_201n) => { const d = new Uint8Array(26); d.set([0x66, 0x06, 0x3d, 0x12, 0x01, 0xda, 0xeb, 0xea]); const v = new DataView(d.buffer); v.setBigUint64(8, tokens, true); v.setBigUint64(16, max, true); return d; };
  const BUDGET = "ComputeBudget111111111111111111111111111111", OPEN = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
  // What pump.fun's own library builds for this wallet and this coin (createV2AndBuyInstructions, without the create).
  const WALLET = "CPafwPwks5mwDvrsQ2eyvexBnmBTBmrVKmVNRCpzLcRx", COIN = "DEJKNGHvvn8oxQpsj9Gjb9coudQb3Kw1ZwXrXYUfH4Eu", HOLDER = "BHQ2CaZx3qTKSKYrm7CBtLRTcT4MJeZDDyDQyHcbDnz7", want = { wallet: WALLET, mint: COIN };
  const SYSTEM = "11111111111111111111111111111111", TOKEN = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", OPENS = [WALLET, HOLDER, WALLET, COIN, SYSTEM, TOKEN];
  const BUYS = ["4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf", "CNaWujkaWxE941VET8qLp85qw83XWRpjneFWUZf9u7Fw", COIN, "NyEf3qr2iSLRvXeLj58vb7GgwzjTDfRP51FQs4YiU4V", "8UM6RVHmZyTMKpefZd3QZbp8cyH9aFmVezQSDDhewLrY", HOLDER, WALLET, SYSTEM, TOKEN];
  const limit = (units: number) => { const d = new Uint8Array(5); d[0] = 2; new DataView(d.buffer).setUint32(1, units, true); return { program: BUDGET, accounts: [], data: d }; };
  const price = (each: bigint) => { const d = new Uint8Array(9); d[0] = 3; new DataView(d.buffer).setBigUint64(1, each, true); return { program: BUDGET, accounts: [], data: d }; };
  const budget = limit(250_000), account = { program: OPEN, accounts: OPENS, data: new Uint8Array([1]) }, order = (data: Uint8Array, accounts: string[] = BUYS) => ({ program: PERC_PUMP_PROGRAM, accounts, data });
  it("is 0.01 SOL and may cost at most twice that", () => { expect(PERC_FIRST_BUY_LAMPORTS).toBe(10_000_000n); expect(PERC_FIRST_BUY_MAX_LAMPORTS).toBe(20_000_000n); });
  it("reads a pump.fun buy and refuses other bytes", () => {
    expect(percPumpBuyRead(buy(20_000_000n))).toEqual({ tokens: 353_134_727_201n, maxLamports: 20_000_000n });
    expect(percPumpBuyRead(new Uint8Array(26))).toBeNull();
  });
  it("lets the wallet sign only one capped buy, with nothing else beside its own token account", () => {
    const good = order(buy(PERC_FIRST_BUY_MAX_LAMPORTS));
    expect(percFirstBuyProblem([budget, price(50_000n), account, good], want)).toBeNull();
    expect(percFirstBuyProblem([budget, account, order(buy(PERC_FIRST_BUY_MAX_LAMPORTS + 1n))], want)).not.toBeNull();
    expect(percFirstBuyProblem([account, order(buy(1n)), order(buy(1n))], want)).not.toBeNull();
    expect(percFirstBuyProblem([account, account, good], want)).not.toBeNull();
    expect(percFirstBuyProblem([good], want)).not.toBeNull();
    expect(percFirstBuyProblem([account, order(buy(1n)), { program: SYSTEM, accounts: [], data: new Uint8Array([2, 0, 0, 0]) }], want)).not.toBeNull();
    expect(percFirstBuyProblem([account, order(new Uint8Array(26))], want)).not.toBeNull();
    expect(percFirstBuyProblem([budget, account], want)).not.toBeNull();
  });
  it("is refused when another coin is bought, somebody else gets it or its account, or another wallet pays", () => {
    const good = order(buy(1n)), other = A, swap = (list: string[], at: number) => list.map((x, i) => (i === at ? other : x));
    expect(percFirstBuyProblem([account, good], want)).toBeNull();
    for (const at of [0, 1, 2, 3]) expect(percFirstBuyProblem([{ ...account, accounts: swap(OPENS, at) }, good], want), `opening, account ${at}`).not.toBeNull();
    for (const at of [2, 5, 6]) expect(percFirstBuyProblem([account, order(buy(1n), swap(BUYS, at))], want), `buy, account ${at}`).not.toBeNull();
    expect(percFirstBuyProblem([account, good], { ...want, mint: other })).not.toBeNull();
    expect(percFirstBuyProblem([account, good], { ...want, wallet: other })).not.toBeNull();
    expect(percFirstBuyProblem([{ ...account, data: new Uint8Array([2]) }, good], want)).not.toBeNull();
  });
  it("is refused when its place in a block costs more than 0.0001 SOL", () => {
    const good = order(buy(1n)), ask = (...budgets: ReturnType<typeof limit>[]) => percFirstBuyProblem([...budgets, account, good], want);
    expect(percPriorityFee([limit(250_000).data, price(50_000n).data])).toBe(12_500n);
    expect(ask(limit(250_000), price(400_000n))).toBeNull(); expect(ask(limit(250_000), price(400_001n))).not.toBeNull();
    // without a limit of its own a transaction is counted with the most units there are
    expect(ask(price(50_000n))).toBeNull(); expect(ask(price(80_000n))).not.toBeNull();
    expect(ask(limit(250_000), price(2n ** 64n - 1n))).not.toBeNull(); expect(ask(price(1n), price(1n))).not.toBeNull(); expect(ask(limit(1), limit(1))).not.toBeNull();
    // the old form of the budget, with an extra fee of its own
    expect(ask({ program: BUDGET, accounts: [], data: new Uint8Array([0, 0, 0, 0, 0, 255, 255, 255, 255]) })).not.toBeNull();
  });
});
