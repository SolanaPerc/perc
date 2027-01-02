/**
 * Coins launched from PERC on Meteora, paired to PERC. Pure: no Solana library, no network.
 * The coin trades against PERC on a Meteora bonding curve whose numbers are fixed here and written by the server, so
 * buying the coin means buying PERC first. The visitor's wallet signs and pays; the curve's trading fees, paid in
 * PERC, belong to the coin's own wallet (a key the site holds), which burns them or puts them into a perp position,
 * and all liquidity is locked for good when the curve graduates to its Meteora pool. Coins launched before
 * 28 Dec 2026 pay their fees to the launcher.
 */
import { PERC_LAUNCH_NOT_ASKED, percCoinDetailsUrl, percSame, percTextBytes, percWordBytes, type PercStep } from "./perc-pump";
import { PERC_BURN_COIN } from "./perp-fees";

/** The one curve offered: values are counted in PERC. One billion coins, all of them on the curve. */
/** The launcher's first buy sits inside the coin's own creation and pays the normal fee; every later buy in the first seconds pays the guard's high fee (measured on the private chain: without this the first buy lost 99% to the fee). */
export const PERC_METEORA = { quote: PERC_BURN_COIN, quoteSymbol: "PERC", quoteDecimals: 6, start: 10_000_000, graduation: 150_000_000, fee: 1, locked: 100, guard: 5, minFeeFirstBuy: 1 } as const;
/** PERC units of buying that graduate the curve, as Meteora's own arithmetic gives for `PERC_METEORA` (checked in the tests). */
export const PERC_METEORA_THRESHOLD = 30_781_964_423_650n;
export const PERC_METEORA_SUPPLY = 1_000_000_000;
/** Each launch sends this much SOL to the coin's wallet: its network fees, its PERC account and its trading account deposit. */
export const PERC_METEORA_GAS_LAMPORTS = 20_000_000n;
/**
 * Whether Meteora coin launches with fees to the coin's own wallet are open. True only since the collection, the burn
 * and the PERC-margined position passed `src/test/perc-fuel-perc-private.integration.test.ts` on a private copy of Solana.
 */
export const PERC_METEORA_FUEL_READY: boolean = true;
export const percMeteoraTradeUrl = (mint: string) => `https://jup.ag/swap/${PERC_BURN_COIN}-${mint}`;

export type PercMeteoraChain = {
  quoteMint: string; threshold: string; poolCreator: string; feeClaimer: string; poolConfig: string;
  creatorTradingFeePercentage: number; creatorLocked: number; partnerLocked: number; creatorLiquidity: number; partnerLiquidity: number; migratedPoolFeeBps: number;
};
/**
 * Why a launch is not a PERC-paired coin of this rule set, or null. Read from the confirmed transaction and from the
 * coin's curve and its settings on chain: the coin's and the settings' own keys signed, the curve is paired to PERC,
 * graduates on exactly the buying stated, pays its fees to the launcher and locks all its liquidity.
 */
export function percMeteoraProblem(s: { failed: boolean; signers: readonly string[]; payer: string; mint: string; config: string; chain: PercMeteoraChain | null; /** The coin's own wallet, when its fees go there instead of to the launcher. */ feeWallet?: string }): string | null {
  if (s.failed) return "That transaction failed on Solana.";
  if (!s.signers.includes(s.mint) || !s.signers.includes(s.config)) return "That transaction did not create this coin.";
  const c = s.chain;
  if (!c) return "The coin is not on Meteora yet.";
  if (c.poolConfig !== s.config) return "The coin was created on other settings than the ones prepared here.";
  if (c.quoteMint !== PERC_METEORA.quote) return "This coin is not paired to PERC, so it is not listed.";
  if (c.threshold !== PERC_METEORA_THRESHOLD.toString()) return "This coin's curve is not the one offered here, so it is not listed.";
  if (s.feeWallet) {
    if (c.poolCreator !== s.payer || c.feeClaimer !== s.feeWallet || s.feeWallet === s.payer || c.creatorTradingFeePercentage !== 0) return "This coin's fees do not belong to its own wallet, so it is not listed.";
    if (c.partnerLocked !== PERC_METEORA.locked || c.creatorLocked !== 0 || c.creatorLiquidity !== 0 || c.partnerLiquidity !== 0) return "This coin's liquidity is not fully locked, so it is not listed.";
  } else {
    if (c.poolCreator !== s.payer || c.feeClaimer !== s.payer || c.creatorTradingFeePercentage !== 100) return "This coin's fees do not belong to the wallet that launched it, so it is not listed.";
    if (c.creatorLocked !== PERC_METEORA.locked || c.partnerLocked !== 0 || c.creatorLiquidity !== 0 || c.partnerLiquidity !== 0) return "This coin's liquidity is not fully locked, so it is not listed.";
  }
  if (c.migratedPoolFeeBps !== PERC_METEORA.fee * 100) return "This coin's pool fee is not the one offered here, so it is not listed.";
  return null;
}

/** Meteora's bonding-curve program (checked against Meteora's SDK in the tests). */
export const PERC_METEORA_PROGRAM = "dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN";
/** One step of a transaction: the program called, the accounts in order and the data as hex. */
export type PercLaunchStep = { program: string; accounts: readonly string[]; data: string };
/**
 * Why a confirmed transaction is not the launch the site builds, or null. Every call it makes to Meteora's program must
 * be, byte for byte and account for account, the calls the site's own builder makes for that wallet, coin and settings
 * key, so the trading fee, supply, curve points, vesting, migration fees and every other setting are the offered ones.
 */
export function percMeteoraLaunchProblem(expected: readonly PercLaunchStep[], sent: readonly PercLaunchStep[]): string | null {
  const mine = (steps: readonly PercLaunchStep[]) => steps.filter((s) => s.program === PERC_METEORA_PROGRAM), a = mine(expected), b = mine(sent);
  const same = (x: PercLaunchStep, y: PercLaunchStep | undefined) => !!y && x.data === y.data && x.accounts.length === y.accounts.length && x.accounts.every((k, i) => k === y.accounts[i]);
  return a.length > 0 && a.length === b.length && a.every((e, i) => same(e, b[i])) ? null : "That transaction is not the launch prepared here, so the coin is not listed.";
}

// ---------------------------------------------------------------- what the wallet is asked to sign
/** Meteora's own fixed accounts in a launch: the owner of every curve, and its events. */
export const PERC_METEORA_OWNER = "FhVo3mqL8PW5pH5U2CN4XE33DokiyZnUwuGpH2hmHLuM", PERC_METEORA_EVENTS = "8Ks12pbrD6PXxfty1hVQiE9sc289zgU1zHkvXhrSdriF";
/** The settings of `PERC_METEORA` as Meteora's package writes them: always the same bytes. */
export const PERC_METEORA_SETTINGS = "09ca18cb8fd4fc518033023b000000000500010000000000000000b9ae0b000000000000000101010600640000e2110efcfe1b0000205b1aa89999991900000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000006010080c6a47e8d03000080c6a47e8d030000010000000064000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000000010000003e1fc9fdd0fb2563000000000000000035b9fdc638d74f237dc5f0237261000000";
/** How Meteora's create-the-coin and buy calls begin. */
export const PERC_METEORA_COIN = "a976334e916edc9b", PERC_METEORA_BUY = "f8c69e91e17587c8";
const SYSTEM = "11111111111111111111111111111111", TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", OPENER = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", CALLS = "Sysvar1nstructions1111111111111111111111111";
const fromHex = (text: string) => (text.match(/../g) ?? []).map((b) => parseInt(b, 16));
const is = (s: PercStep | undefined, program: string, accounts: readonly (string | undefined)[], data: readonly number[]) => !!s && s.program === program && percSame(s.accounts, accounts) && percSame(s.data, data);
/**
 * Why the prepared settings of a Meteora launch are not what the wallet should sign, or null. They are two steps and nothing
 * else: exactly the offered curve paired with PERC, paid by this wallet, and `PERC_METEORA_GAS_LAMPORTS` from this wallet to
 * the wallet that gets the curve's fees. That is the coin's own wallet, which only the site can derive: here it is only known
 * that it is neither the launcher's, the coin's nor the settings' address.
 */
export function percMeteoraSettingsProblem(steps: readonly PercStep[], want: { wallet: string; mint: string; config: string }): string | null {
  const fees = steps[0]?.accounts[1];
  if (steps.length !== 2 || !fees || [want.wallet, want.mint, want.config, SYSTEM].includes(fees)) return PERC_LAUNCH_NOT_ASKED;
  return is(steps[0], PERC_METEORA_PROGRAM, [want.config, fees, want.wallet, PERC_METEORA.quote, want.wallet, SYSTEM, PERC_METEORA_EVENTS, PERC_METEORA_PROGRAM], fromHex(PERC_METEORA_SETTINGS))
    && is(steps[1], SYSTEM, [want.wallet, fees], [2, 0, 0, 0, ...percWordBytes(PERC_METEORA_GAS_LAMPORTS)]) ? null : PERC_LAUNCH_NOT_ASKED;
}
/**
 * Why the prepared Meteora coin is not one the wallet should sign, or null. It creates this coin once on those settings, with
 * the name, ticker and details address asked for; opens this wallet's own accounts for the coin and, when it has none yet,
 * for PERC (`holder`); and buys the coin once for exactly `firstBuy` PERC from that account into the coin's. Nothing else.
 * The curve and its two vaults (the same three in both calls) are derived by Meteora's own program.
 */
export function percMeteoraCoinProblem(steps: readonly PercStep[], want: { wallet: string; mint: string; config: string; name: string; symbol: string; holder: string; firstBuy: bigint }): string | null {
  const bad = PERC_LAUNCH_NOT_ASKED, perc = PERC_METEORA.quote, [pool, coins, percs] = steps[0]?.accounts.slice(5, 8) ?? [], opens = steps.slice(1, -1), coinOpen = opens.at(-1), to = coinOpen?.accounts[1];
  const opening = (s: PercStep | undefined, account: string | undefined, mint: string, token: string) => is(s, OPENER, [want.wallet, account, want.wallet, mint, SYSTEM, token], [1]);
  if (!pool || !coins || !percs || !to || to === want.holder || (opens.length !== 1 && !(opens.length === 2 && opening(opens[0], want.holder, perc, TOKEN)))) return bad;
  if (!is(steps[0], PERC_METEORA_PROGRAM, [want.config, PERC_METEORA_OWNER, want.wallet, want.mint, perc, pool, coins, percs, want.wallet, TOKEN, TOKEN_2022, SYSTEM, PERC_METEORA_EVENTS, PERC_METEORA_PROGRAM],
    [...fromHex(PERC_METEORA_COIN), ...percTextBytes(want.name), ...percTextBytes(want.symbol.toUpperCase()), ...percTextBytes(percCoinDetailsUrl(want.mint))])) return bad;
  return opening(coinOpen, to, want.mint, TOKEN_2022)
    && is(steps.at(-1), PERC_METEORA_PROGRAM, [PERC_METEORA_OWNER, want.config, pool, want.holder, to, coins, percs, want.mint, perc, want.wallet, TOKEN_2022, TOKEN, PERC_METEORA_PROGRAM, PERC_METEORA_EVENTS, PERC_METEORA_PROGRAM, CALLS],
      [...fromHex(PERC_METEORA_BUY), ...percWordBytes(want.firstBuy), ...percWordBytes(1n)]) ? null : bad;
}
