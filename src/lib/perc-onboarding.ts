/**
 * What a visitor is told before a first deposit: who holds the money, what it backs, what it costs and how it can be
 * lost. Pure. Every number comes from the market that was read; a number that was not read is left out, never guessed.
 * Nothing here promises an outcome: no sentence says an exit, a fill or a liquidation "always" happens.
 */
export type PercDepositFact = { id: "custody" | "collateral" | "fees" | "liquidation"; title: string; text: string };

const percent = (bps: bigint) => `${(Number(bps) / 100).toFixed(Number(bps) % 100 === 0 ? 0 : Number(bps) % 10 === 0 ? 1 : 2)}%`;

export function percDepositFacts(m: {
  /** The market's margin coin, as shown: USDC or PERC. */
  unit: string;
  /** Trade fee, opening margin and liquidation margin in hundredths of a percent, as read from the market; null when not read. */
  feeBps: bigint | null; imBps: bigint | null; mmBps: bigint | null;
  /** Whether deposits are real money (mainnet) or test coins. */
  real: boolean;
  /** Whether the site's liquidation runner is switched on. */
  runnerLive: boolean;
}): PercDepositFact[] {
  const money = m.real ? "real money" : "test coins with no value";
  return [
    {
      id: "custody", title: "Who holds it",
      text: `A deposit leaves your wallet and sits in the engine’s programs on Solana, in an account only your wallet can trade with or withdraw from. If you connected your own wallet, you sign every step and this site never holds your key. If you use a PERC account (username and password), the site holds that wallet’s key and signs for you, and a lost password cannot be reset. Nobody outside PERC has reviewed the engine’s programs.`,
    },
    {
      id: "collateral", title: "What it backs",
      text: `Deposits here are ${m.unit}, ${money}. Everything you deposit in this market backs your position in it: there is one account per market, so a loss can take the whole deposit, not only the amount you put behind one order.${m.imBps !== null && m.imBps > 0n ? ` Opening a position needs at least ${percent(m.imBps)} of its value on deposit, which is up to ${(10_000 / Number(m.imBps)).toFixed(Number(10_000n % m.imBps) === 0 ? 0 : 1)}x leverage.` : ""} Profit and loss are paid in ${m.unit}.`,
    },
    {
      id: "fees", title: "What it costs",
      text: `${m.feeBps !== null ? `Each order pays a trade fee of ${percent(m.feeBps)} of its value` : "Each order pays the market’s trade fee"}, taken in ${m.unit} from your deposit, and Solana’s network fee in SOL. Your first deposit in a market also pays Solana’s one-time rent for the account. Orders fill at the pool’s quote, which can be worse than the market price; the review shows it before you sign. These markets charge no funding.`,
    },
    {
      id: "liquidation", title: "How it can be lost",
      text: `${m.mmBps !== null ? `If your deposit plus the position’s running result falls below ${percent(m.mmBps)} of the position’s value` : "If your deposit plus the position’s running result falls below the market’s liquidation margin"}, the position can be liquidated: closed at the market price with a liquidation fee, which can leave nothing of the deposit. The liquidation price on this screen is an estimate. ${m.runnerLive ? "Liquidations are carried out by a runner this website hosts; if it stops, a position may stay open longer than it should." : "The site’s liquidation runner is switched off right now, so a position past that line may stay open."} A stop order is a trigger the site checks about every five minutes, not a guarantee.`,
    },
  ];
}

/** A PERC account against a connected wallet, row by row, shown before either is funded. */
export const PERC_CUSTODY_COMPARE: readonly { id: string; topic: string; account: string; wallet: string }[] = [
  { id: "key", topic: "Who holds the key", account: "This site. It makes the wallet for you and holds its key on its servers.", wallet: "You. The key stays in your wallet app; this site never sees it." },
  { id: "sign", topic: "Who signs", account: "The site signs as soon as you press a button, with no pop-up, while you are signed in.", wallet: "You approve every transaction in your wallet." },
  { id: "access", topic: "Who can move the money", account: "Anyone with your username and password, and the second step if you turned it on. The site’s operator also could, because it holds the key.", wallet: "Only someone with your wallet’s key or recovery phrase." },
  { id: "recovery", topic: "If you lose access", account: "There is no email and no password reset. Exporting the key while signed in is the only backup.", wallet: "Your wallet’s own recovery phrase. This site cannot help." },
  { id: "down", topic: "If this website is unavailable", account: "Nothing can be signed for the account until the site is back, unless you exported the key and use it in a wallet app.", wallet: "Your wallet can still sign, but this site’s screens and its connection to Solana would be missing." },
  { id: "extra", topic: "Only here", account: "Limit, stop and take-profit orders, which the site keeps and sends for you.", wallet: "None of those: every order is sent when you sign it." },
];

export type PercFundingFact = { id: string; title: string; text: string };
/** What a visitor is told before sending money to a PERC account's address. */
export function percAccountFundingFacts(): PercFundingFact[] {
  return [
    { id: "custody", title: "Who holds it", text: "The site holds this account’s key and signs what you ask for. That is custody by the site: it depends on the site’s servers and on whoever operates them. Prefer your own key? Sign out and use Connect wallet." },
    { id: "access", title: "Who can move it", text: "Anyone who has your username and password can trade, withdraw or export the key. Turn on the second sign-in step, and export the key as a backup: a lost password cannot be reset." },
    { id: "network", title: "What to send", text: "Solana mainnet only: SOL, USDC or PERC, real money. Coins sent on another network or to a mistyped address are lost, and no transfer can be undone. Keep a little SOL for network fees." },
    { id: "collateral", title: "Balance is not collateral", text: "Money at this address is a wallet balance. Depositing it into a market is a second step, and from then on it backs that market’s position and can be lost to it. Market collateral comes back here through Positions before it can be withdrawn." },
    { id: "risk", title: "What can go wrong", text: "Experimental software on an engine nobody outside PERC has reviewed. Keep only what you are ready to trade with. Liquidations and waiting orders depend on runners this website hosts, which can stop." },
  ];
}
/** What a visitor is told before depositing into a shared vault. Numbers are the vault's own terms as read from Solana; an unread term is left out. */
export function percVaultDepositFacts(v: { unit: string; cap: string | null; min: string | null; instant: boolean | null; marketLabel: string }): PercFundingFact[] {
  return [
    { id: "custody", title: "Who holds it", text: `Your ${v.unit} leaves your wallet and sits in the engine under the vault’s own address, as part of the pool behind ${v.marketLabel}. No person’s wallet can withdraw it; the vault program pays out against shares. PERC’s deploy wallet can replace that program, and nobody outside PERC has reviewed it.` },
    { id: "collateral", title: "What it backs", text: `The pool takes the other side of every trade on that market. Traders’ profits are the pool’s losses and lower every share equally; there is no protected class, no insurance for depositors and no promised return.` },
    { id: "fees", title: "What it costs", text: `The vault charges no deposit or withdrawal fee of its own. You pay Solana’s network fee in SOL and, on a first deposit, a small refundable rent for your receipt account. Shares are rounded against the person acting${v.min ? `; the smallest deposit is ${v.min} ${v.unit}` : ""}${v.cap ? ` and the vault stops taking deposits at ${v.cap} ${v.unit}` : ""}.` },
    { id: "exit", title: "Getting out", text: `${v.instant === null ? "A withdrawal follows the vault’s own waiting rule." : v.instant ? "This vault has no waiting period, so a withdrawal that the program accepts is paid in the same transaction." : "A withdrawal waits the vault’s delay before it is paid."} It is paid at the vault’s value then, only from capital the engine reports as free: open positions against the pool, a loss, a stale price or a network failure can delay or reduce it. It is not guaranteed.` },
    { id: "loss", title: "How it can be lost", text: `A run of winning traders, a sharp price move, a liquidation the runner misses, a defect in the vault or engine programs, or a stale price. The engine’s stale-price defect is not fixed. Deposit only what you can afford to lose.` },
  ];
}
