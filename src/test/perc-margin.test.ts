// @vitest-environment node
// The margin coin of a market: USDC or PERC, fixed per market, and what every builder and runner does with it.
import { describe, expect, it } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import fixture from "./fixtures/perp-trade-accounts.json";
import { PERC_MARGINS, PERC_MARGIN_PERC, PERC_NET, percMargin, percMarginName } from "@/lib/perp-network";
import { PERC_BURN_COIN, PERC_BURN_MIN_PERC, percBurnMoveProblem, percBurnNext } from "@/lib/perp-fees";
import { PERC_AMM_CTX_SIZE, PERC_ADAPTER_CFG_SIZE, PERC_PORTFOLIO_SIZE, percFeed, percPoolProblem } from "@/lib/perp-trade";
import { percDepositInstructions, percLiquidateInstructions, percTradableLaunch, percWithdrawInstructions } from "@/lib/perp-trade-tx";
import { percHolder } from "@/lib/perp-launch-tx";
import { PERC_FUEL_GAS } from "@/lib/perc-fuel";

const k = fixture.keys, raw = (name: keyof typeof fixture.accounts) => ({ owner: fixture.accounts[name].owner, data: new Uint8Array(Buffer.from(fixture.accounts[name].data, "base64")) });
const key = () => Keypair.generate().publicKey, perc = new PublicKey(PERC_MARGIN_PERC);
const uses = (ixs: { keys: { pubkey: PublicKey }[] }[], address: PublicKey) => ixs.some((ix) => ix.keys.some((m) => m.pubkey.equals(address)));

describe("PERC margin coins", () => {
  it("offers USDC and PERC, and PERC is the coin the burn runner burns", () => {
    expect(PERC_MARGINS.map((m) => m.name)).toEqual(["USDC", "PERC"]);
    expect(PERC_MARGIN_PERC).toBe(PERC_BURN_COIN);
    expect(percMargin(PERC_MARGIN_PERC)?.freezable).toBe(false);
    expect(percMarginName(PERC_NET.coin)).toBe("USDC");
    expect(percMargin(key().toBase58())).toBeNull();
  });
  it("lists a pool margined in PERC and refuses any other coin", () => {
    const good = { engine: k.engine, market: k.market, dex: k.dex, launcher: k.launcher, symbol: "SOL", cfg: k.cfg, rules: k.rules, pool: k.pool, priceAuthority: k.priceAuthority, accounts: { market: raw("market"), cfg: raw("cfg"), rules: raw("rules"), pool: raw("pool") } };
    expect(percPoolProblem({ ...good, coin: PERC_MARGIN_PERC })).toBeNull();
    expect(percPoolProblem({ ...good, coin: key().toBase58() })).toMatch(/not margined in a coin/);
  });
  it("moves a PERC market's deposits, withdrawals and liquidation fees in PERC, never in USDC", async () => {
    const wallet = key(), dex = key(), usdc = new PublicKey(PERC_NET.coin), keys = { dex, market: key(), cfg: key(), rules: key(), pool: key(), feed: key(), coin: perc };
    const deposit = await percDepositInstructions(keys, { wallet, units: 5n, accountRent: null });
    const withdraw = percWithdrawInstructions(keys, { wallet, account: key(), units: 5n, updatePrice: false, open: false, unpaid: false });
    const liquidate = percLiquidateInstructions(keys, { account: key(), feeTo: percHolder(perc, wallet), updatePrice: false });
    for (const ixs of [deposit, withdraw, liquidate]) { expect(uses(ixs, perc)).toBe(true); expect(uses(ixs, usdc)).toBe(false); }
    expect(uses(deposit, percHolder(perc, wallet))).toBe(true);
    const plain = await percDepositInstructions({ dex }, { wallet, units: 5n, accountRent: null });
    expect(uses(plain, usdc)).toBe(true); expect(uses(plain, perc)).toBe(false);
  });
  it("builds a PERC-margined launch only in a PERC pool size, with every coin account in PERC", async () => {
    const feed = percFeed("SOL")!, payer = key(), margin = percMargin(PERC_MARGIN_PERC)!, rents = { dex: 1, market: 1, cfg: 1, account: 1, rules: 1 }, brief = { name: "Solana", symbol: "SOL", price: 60, leverage: 10 as const, feeBps: 10 as const };
    const keys = { payer, dex: key(), market: key(), cfg: key(), rules: key() };
    const built = await percTradableLaunch(brief, feed, keys, rents, margin.poolSizes[0]!, undefined, margin), all = [...built.market, ...built.pool, ...built.open];
    expect(uses(all, perc)).toBe(true); expect(uses(all, new PublicKey(PERC_NET.coin))).toBe(false);
    await expect(percTradableLaunch(brief, feed, keys, rents, 1_000n * 1_000_000n, undefined, margin)).rejects.toThrow(/pool size/);
    await expect(percTradableLaunch(brief, feed, keys, rents, margin.poolSizes[0]!)).rejects.toThrow(/pool size/);
    void [PERC_AMM_CTX_SIZE, PERC_ADAPTER_CFG_SIZE, PERC_PORTFOLIO_SIZE, PERC_FUEL_GAS];
  });
  it("burns a PERC market's fees without buying: the claim brings PERC and the next step burns it", () => {
    const step = percBurnNext({ perc: 0n, usdc: 0n, markets: [{ market: "m", accrued: PERC_BURN_MIN_PERC, perc: true }] });
    expect(step).toEqual({ kind: "claim", market: "m", units: PERC_BURN_MIN_PERC, perc: true });
    expect(percBurnNext({ perc: 0n, usdc: 0n, markets: [{ market: "m", accrued: PERC_BURN_MIN_PERC - 1n, perc: true }] })).toBeNull();
    const before = { lamports: 10_000_000n, usdc: 0n, perc: 0n };
    expect(percBurnMoveProblem(step!, before, { lamports: 9_995_000n, usdc: 0n, perc: PERC_BURN_MIN_PERC })).toBeNull();
    expect(percBurnMoveProblem(step!, before, { lamports: 9_995_000n, usdc: PERC_BURN_MIN_PERC, perc: 0n })).toMatch(/exactly/);
    expect(percBurnNext({ perc: PERC_BURN_MIN_PERC, usdc: 0n, markets: [] })).toEqual({ kind: "burn", units: PERC_BURN_MIN_PERC });
  });
});
