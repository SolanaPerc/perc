/**
 * A wallet's money on PERC's markets, added up per margin coin. Pure. USDC and PERC are never added together, and
 * a number that was not read is reported as missing, never as zero.
 */
export type PercPortfolioRow = {
  /** The market's margin coin, as shown: USDC or PERC. */
  coin: string;
  /** Free deposit and margin locked behind positions, as the engine holds them; null when the account was not read. */
  capital: bigint | null; locked: bigint | null;
  /** Whether a position is open, and its running result at the market price; null when entry or price is not known. */
  open: boolean; pnl: bigint | null;
};
export type PercPortfolioCoin = {
  coin: string; markets: number; positions: number;
  /** Everything deposited: free plus locked. Null when any account of this coin was not read. */
  deposited: bigint | null;
  /** Locked behind open positions. */
  locked: bigint | null;
  /** Not backing a position. The most a withdrawal could ask for; the engine still checks each one. */
  free: bigint | null;
  /** Running result of open positions whose entry is known; `pnlMissing` counts the positions left out. Null when none is known. */
  unrealized: bigint | null; pnlMissing: number;
};
export function percPortfolioTotals(rows: readonly PercPortfolioRow[]): PercPortfolioCoin[] {
  const out = new Map<string, PercPortfolioCoin & { unread: boolean }>();
  for (const r of rows) {
    const t = out.get(r.coin) ?? { coin: r.coin, markets: 0, positions: 0, deposited: 0n, locked: 0n, free: 0n, unrealized: null, pnlMissing: 0, unread: false };
    t.markets += 1;
    if (r.capital === null || r.locked === null) t.unread = true;
    else { t.free = (t.free ?? 0n) + r.capital; t.locked = (t.locked ?? 0n) + r.locked; t.deposited = (t.deposited ?? 0n) + r.capital + r.locked; }
    if (r.open) { t.positions += 1; if (r.pnl === null) t.pnlMissing += 1; else t.unrealized = (t.unrealized ?? 0n) + r.pnl; }
    out.set(r.coin, t);
  }
  return [...out.values()].map(({ unread, ...t }) => (unread ? { ...t, deposited: null, locked: null, free: null } : t)).sort((a, b) => a.coin.localeCompare(b.coin) * -1);
}
/** Words for a total that may be missing. */
export const percPortfolioWords = {
  realized: "Not kept as a total. A closed position’s result is already inside Deposited; each close has its own receipt on Solana.",
  free: "The most a withdrawal can ask for. The engine checks each one and can need a fresh price first.",
  missingPnl: (n: number) => `${n} position${n === 1 ? "" : "s"} left out: entry not known`,
};
