// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { createBurnInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import * as engine from "../../programs/pumpfolio-perps/client/lean/instructions";
import { parseMarket } from "../../programs/pumpfolio-perps/client/lean/parsers";
import fixture from "./fixtures/perp-trade-accounts.json";
import { PERC_BURN_ACCOUNT_RENT, PERC_BURN_COIN, PERC_BURN_FEE_COIN, PERC_BURN_GAS_LAMPORTS, PERC_BURN_MAX_FEE, PERC_BURN_MIN_UNITS, PERC_BURN_UNAVAILABLE, PERC_BURN_WALLET, percBurnMoveProblem, percBurnNext, percBurnProblem, percBurnQuoteRead, percFeeAllocation, percFeeDestinationOf, percFeeLaunchProblem, percMarketFees } from "@/lib/perp-fees";
import { percBurnCoins, percClaimFees } from "@/lib/perp-burn-tx";
import { percTradableLaunch } from "@/lib/perp-trade-tx";
import { percVault } from "@/lib/perp-launch-tx";
import { PERC_PROGRAM } from "@/lib/perp-launch";
import { percFeed, percPoolProblem, PERC_TEST_COIN } from "@/lib/perp-trade";

const k = fixture.keys, raw = (n: keyof typeof fixture.accounts) => new Uint8Array(Buffer.from(fixture.accounts[n].data, "base64"));
const same = (a: { programId: PublicKey; keys: { pubkey: PublicKey; isSigner: boolean; isWritable: boolean }[]; data: Uint8Array }, b: typeof a) => {
  expect(a.programId.toBase58()).toBe(b.programId.toBase58());
  expect(a.keys.map((x) => [x.pubkey.toBase58(), x.isSigner, x.isWritable])).toEqual(b.keys.map((x) => [x.pubkey.toBase58(), x.isSigner, x.isWritable]));
  expect(Buffer.from(a.data).toString("hex")).toBe(Buffer.from(b.data).toString("hex"));
};

describe("PERC fee destination", () => {
  it("keeps developer-fee launches available", () => {
    expect(percFeeLaunchProblem("dev")).toBeNull();
    expect(percFeeLaunchProblem("dev", false)).toBeNull();
  });
  it("refuses automatic burn launches while the burn is not ready, instead of silently paying the developer", () => {
    expect(percFeeLaunchProblem("burn", false)).toBe(PERC_BURN_UNAVAILABLE);
    expect(percFeeLaunchProblem("burn", true)).toBeNull();
  });
  it("allocates all developer fees to the developer, without a team share", () => {
    expect(percFeeAllocation("dev", 1_000_001n)).toEqual({ dev: 1_000_001n, burn: 0n, team: 0n });
  });
  it("allocates all burn fees to the PERC burn, without a developer or team share or lost dust", () => {
    expect(percFeeAllocation("burn", 1_000_001n)).toEqual({ dev: 0n, burn: 1_000_001n, team: 0n });
  });
  it("refuses negative trade fees", () => {
    expect(() => percFeeAllocation("burn", -1n)).toThrow("Trade fees cannot be negative");
  });
  it("lists a market only when its fees go to the wallet that launched it or to the burn wallet", () => {
    expect(percFeeDestinationOf(k.launcher, k.launcher)).toBe("dev");
    expect(percFeeDestinationOf(PERC_BURN_WALLET, k.launcher)).toBe("burn");
    expect(percFeeDestinationOf(k.traderWallet, k.launcher)).toBeNull();
  });
  it("reads a market's unclaimed fees and the only key that may claim them", () => {
    const theirs = parseMarket(Buffer.from(raw("market")));
    expect(theirs.rewardAccrued).toBeGreaterThan(0n);
    expect(percMarketFees(raw("market"))).toEqual({ accrued: theirs.rewardAccrued, recipient: theirs.rewardRecipient.toBase58() });
    expect(percMarketFees(raw("pool"))).toBeNull();
  });
});

describe("PERC burn launch", () => {
  const payer = new PublicKey(k.launcher), burn = new PublicKey(PERC_BURN_WALLET), keys = { payer, dex: Keypair.generate().publicKey, market: Keypair.generate().publicKey, cfg: Keypair.generate().publicKey, rules: Keypair.generate().publicKey };
  const rents = { dex: 1, market: 2, cfg: 3, account: 4, rules: 5 }, brief = { name: "Solana", symbol: "SOL", price: 60, leverage: 10 as const, feeBps: 10 as const };
  it("fixes the burn wallet as the market's only fee recipient and sends it the network-fee SOL, leaving the pool with the launcher", async () => {
    const dev = await percTradableLaunch(brief, percFeed("SOL")!, keys, rents, 100_000_000n), b = await percTradableLaunch(brief, percFeed("SOL")!, keys, rents, 100_000_000n, { to: burn, gas: PERC_BURN_GAS_LAMPORTS });
    const create = (l: typeof dev) => l.market.find((i) => i.programId.toBase58() === PERC_PROGRAM && i.data[0] === 2)!;
    expect(new PublicKey(create(dev).data.subarray(81, 113)).toBase58()).toBe(k.launcher);
    expect(new PublicKey(create(b).data.subarray(81, 113)).toBase58()).toBe(PERC_BURN_WALLET);
    expect(b.market.length).toBe(dev.market.length + 1);
    same(b.market.at(-1)!, SystemProgram.transfer({ fromPubkey: payer, toPubkey: burn, lamports: PERC_BURN_GAS_LAMPORTS }));
    expect(b.poolAccount.toBase58()).toBe(dev.poolAccount.toBase58());
    expect(b.pool.map((i) => Buffer.from(i.data).toString("hex"))).toEqual(dev.pool.map((i) => Buffer.from(i.data).toString("hex")));
  });
  it("checks a burn market's pool against the burn wallet as fee recipient, never against another key", () => {
    const bytes = (n: keyof typeof fixture.accounts) => ({ owner: fixture.accounts[n].owner, data: raw(n) });
    const good = { engine: k.engine, market: k.market, dex: k.dex, launcher: k.launcher, coin: PERC_TEST_COIN, symbol: "SOL", cfg: k.cfg, rules: k.rules, pool: k.pool, priceAuthority: k.priceAuthority, accounts: { market: bytes("market"), cfg: bytes("cfg"), rules: bytes("rules"), pool: bytes("pool") } };
    expect(percPoolProblem(good)).toBeNull();
    expect(percPoolProblem({ ...good, feesTo: k.launcher })).toBeNull();
    expect(percPoolProblem({ ...good, feesTo: PERC_BURN_WALLET })).not.toBeNull();
  });
});

describe("PERC burn transactions", () => {
  const dex = new PublicKey(k.dex), market = new PublicKey(k.market), me = new PublicKey(PERC_BURN_WALLET), usdc = new PublicKey(PERC_BURN_FEE_COIN), perc = new PublicKey(PERC_BURN_COIN);
  it("claims a market's fees exactly as the engine's own client does, into the burn wallet's own account", () => {
    same(percClaimFees({ dex, market, recipient: me, coin: usdc, units: 1_234_567n }), engine.claimReward(new PublicKey(PERC_PROGRAM), { dex, mint: usdc, vault: percVault(dex)[0] }, { market, rewardAuth: me, destToken: getAssociatedTokenAddressSync(usdc, me), amount: 1_234_567n }));
  });
  it("burns PERC exactly as the token library does", () => {
    same(percBurnCoins({ coin: perc, owner: me, units: 8_618_677_541n }), createBurnInstruction(getAssociatedTokenAddressSync(perc, me), perc, me, 8_618_677_541n));
    expect(() => percBurnCoins({ coin: perc, owner: me, units: 0n })).toThrow();
  });
});

describe("PERC burn runner rules", () => {
  it("stops while switched off, off mainnet or without SOL for fees", () => {
    expect(percBurnProblem({ enabled: false, real: true, lamports: 10_000_000n })).toMatch(/switched off/);
    expect(percBurnProblem({ enabled: true, real: false, lamports: 10_000_000n })).toMatch(/mainnet/);
    expect(percBurnProblem({ enabled: true, real: true, lamports: 2_999_999n })).toMatch(/SOL/);
    expect(percBurnProblem({ enabled: true, real: true, lamports: 3_000_000n })).toBeNull();
  });
  it("burns held PERC first, then buys with held USDC, then claims the fullest market from 1 USDC up", () => {
    const markets = [{ market: "a", accrued: 1_500_000n }, { market: "b", accrued: 4_000_000n }];
    expect(percBurnNext({ perc: 5n, usdc: 9_000_000n, markets })).toEqual({ kind: "burn", units: 5n });
    expect(percBurnNext({ perc: 0n, usdc: PERC_BURN_MIN_UNITS, markets })).toEqual({ kind: "buy", units: 1_000_000n });
    expect(percBurnNext({ perc: 0n, usdc: 999_999n, markets })).toEqual({ kind: "claim", market: "b", units: 4_000_000n });
    expect(percBurnNext({ perc: 0n, usdc: 999_999n, markets: [{ market: "a", accrued: 999_999n }] })).toBeNull();
    expect(percBurnNext({ perc: 0n, usdc: 0n, markets: [] })).toBeNull();
  });
  const quote = { inputMint: PERC_BURN_FEE_COIN, outputMint: PERC_BURN_COIN, inAmount: "1000000", outAmount: "8618677541", otherAmountThreshold: "8532490766", swapMode: "ExactIn", slippageBps: 100, priceImpactPct: "0.0336" };
  it("accepts only a quote that spends exactly the fees on PERC within the slippage and impact limits", () => {
    expect(percBurnQuoteRead(quote, 1_000_000n)).toEqual({ expected: 8_618_677_541n, atLeast: 8_532_490_766n });
    expect(percBurnQuoteRead(quote, 1_000_001n)).toBeNull();
    expect(percBurnQuoteRead({ ...quote, outputMint: PERC_BURN_FEE_COIN }, 1_000_000n)).toBeNull();
    expect(percBurnQuoteRead({ ...quote, inputMint: PERC_BURN_COIN }, 1_000_000n)).toBeNull();
    expect(percBurnQuoteRead({ ...quote, slippageBps: 500 }, 1_000_000n)).toBeNull();
    expect(percBurnQuoteRead({ ...quote, otherAmountThreshold: "8000000000" }, 1_000_000n)).toBeNull();
    expect(percBurnQuoteRead({ ...quote, priceImpactPct: "0.11" }, 1_000_000n)).toBeNull();
    expect(percBurnQuoteRead({ ...quote, priceImpactPct: undefined }, 1_000_000n)).toBeNull();
    expect(percBurnQuoteRead({ ...quote, swapMode: "ExactOut" }, 1_000_000n)).toBeNull();
    expect(percBurnQuoteRead(null, 1_000_000n)).toBeNull();
  });
  const held = { lamports: 10_000_000n, usdc: 0n, perc: 0n };
  it("sends a claim only when it adds exactly the fees and costs no more than network fees", () => {
    const step = { kind: "claim" as const, market: "a", units: 2_000_000n };
    expect(percBurnMoveProblem(step, held, { ...held, lamports: held.lamports - 5_000n, usdc: 2_000_000n })).toBeNull();
    expect(percBurnMoveProblem(step, held, { ...held, usdc: 1_999_999n })).not.toBeNull();
    expect(percBurnMoveProblem(step, held, { ...held, lamports: held.lamports - PERC_BURN_ACCOUNT_RENT - 5_000n, usdc: 2_000_000n })).toMatch(/SOL/);
    expect(percBurnMoveProblem(step, held, { ...held, lamports: held.lamports - PERC_BURN_ACCOUNT_RENT - 5_000n, usdc: 2_000_000n }, { newAccounts: 1 })).toBeNull();
  });
  it("sends a purchase only when it spends exactly the fees and brings at least the quoted PERC", () => {
    const step = { kind: "buy" as const, units: 2_000_000n }, before = { ...held, usdc: 2_000_000n };
    expect(percBurnMoveProblem(step, before, { lamports: held.lamports - 20_000n, usdc: 0n, perc: 900n }, { atLeast: 900n })).toBeNull();
    expect(percBurnMoveProblem(step, before, { lamports: held.lamports - 20_000n, usdc: 0n, perc: 899n }, { atLeast: 900n })).toMatch(/less PERC/);
    expect(percBurnMoveProblem(step, before, { lamports: held.lamports - 20_000n, usdc: 1n, perc: 900n }, { atLeast: 900n })).toMatch(/exactly/);
    expect(percBurnMoveProblem(step, before, { lamports: held.lamports - 20_000n, usdc: 0n, perc: 900n })).not.toBeNull();
    expect(percBurnMoveProblem(step, before, { lamports: held.lamports - PERC_BURN_MAX_FEE - 1n, usdc: 0n, perc: 900n }, { atLeast: 900n })).toMatch(/SOL/);
  });
  it("sends a burn only when it removes exactly the PERC held and nothing else", () => {
    const step = { kind: "burn" as const, units: 900n }, before = { ...held, perc: 900n };
    expect(percBurnMoveProblem(step, before, { ...held, lamports: held.lamports - 5_000n })).toBeNull();
    expect(percBurnMoveProblem(step, before, { ...held, perc: 1n })).not.toBeNull();
    expect(percBurnMoveProblem(step, { ...before, usdc: 5n }, { ...held, usdc: 0n })).not.toBeNull();
  });
});
