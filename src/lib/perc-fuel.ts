/** Rules for new coins whose creator fees fund perps. Existing burn coins never enter this path. */
import { z } from "zod";

export const PERC_FUEL_READY = true;
export const PERC_FUEL_CHOICES = [
  { kind: "long-coin", label: "Long this coin", detail: "Earn fees, build this coin’s perp pool, then fund a long." },
  { kind: "market", label: "Choose a perp", detail: "Earn fees and fund a long or short on a selected PERC market." },
  { kind: "pool", label: "Fund its perp pool", detail: "Earn fees and build the USDC pool behind this coin’s perp market." },
] as const;
export type PercFuelKind = (typeof PERC_FUEL_CHOICES)[number]["kind"];
const address = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
const leverage = z.union([z.literal(2), z.literal(5), z.literal(10), z.literal(20), z.literal(100)]);
const coinLeverage = z.union([z.literal(2), z.literal(5)]);
/** What a Meteora coin's fees can do. They arrive as PERC, so they are burned as they are, or put into a market margined in PERC. */
export const PERC_FUEL_PERC_CHOICES = [
  { kind: "burn", label: "Burn PERC", detail: "The coin’s trading fees arrive as PERC and are burned." },
  { kind: "market", label: "Choose a perp", detail: "The coin’s PERC fees fund a long or short on a PERC market that is margined in PERC." },
] as const;
export const percFuelSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("burn") }),
  z.object({ kind: z.literal("long-coin"), leverage: coinLeverage }),
  z.object({ kind: z.literal("market"), market: address, long: z.boolean(), leverage }),
  z.object({ kind: z.literal("pool"), leverage: coinLeverage }),
]);
export type PercFuelPlan = z.infer<typeof percFuelSchema>;
export const PERC_FUEL_TAG = "perc-coin-strategy-v1";
export const PERC_FUEL_POOL = 100_000_000n;
export const PERC_FUEL_POOL_TOTAL = 120_000_000n;
export const PERC_FUEL_GAS = 3_000_000n;
export const PERC_FUEL_MIN_SWAP = 10_000_000n;
export const PERC_FUEL_MIN_CLAIM = 1_000_000n;
export const PERC_FUEL_MAX_SWAP = 1_000_000_000n;
export const PERC_FUEL_MAX_FEE = 100_000n;

/** Refuse before saving or signing, never fall back to burn or pay the launcher. */
export function percFuelLaunchProblem(plan: PercFuelPlan | null, ready = PERC_FUEL_READY): string | null {
  return plan && !ready ? "Fee-funded perps are not enabled yet. No coin or payment will be sent with this choice." : null;
}
export function percFuelTargetProblem(p: PercFuelPlan, m: { address: string; open: boolean; maxLeverage: number } | null): string | null {
  if (p.kind !== "market") return null;
  if (!m || m.address !== p.market || !m.open) return "Choose an open PERC market.";
  return p.leverage > m.maxLeverage ? "Choose leverage within this market’s limit." : null;
}
export type PercFuelStep = { kind: "collect" | "swap" | "seed-pool" | "launch" | "deposit" | "order"; units: bigint };
/** Only chain-read money is available. No payments or withdrawals to a launcher exist in this plan. */
export function percFuelNext(s: {
  enabled: boolean; confirmed: boolean; unsettled: boolean; kind: PercFuelKind;
  lamports: bigint; reserve: bigint; usdc: bigint; waitingFees: bigint;
  marketOpen: boolean; poolFunded: boolean; deposited: bigint; locked: bigint;
}): PercFuelStep | null {
  if (!s.enabled || !s.confirmed || s.unsettled) return null;
  if (s.waitingFees >= PERC_FUEL_MIN_CLAIM && s.lamports >= PERC_FUEL_MAX_FEE) return { kind: "collect", units: s.waitingFees };
  const spendable = s.lamports - s.reserve;
  if (spendable >= PERC_FUEL_MIN_SWAP) return { kind: "swap", units: spendable > PERC_FUEL_MAX_SWAP ? PERC_FUEL_MAX_SWAP : spendable };
  if (s.kind !== "market" && !s.marketOpen) {
    if (!s.poolFunded) return s.usdc >= PERC_FUEL_POOL_TOTAL && s.lamports >= s.reserve ? { kind: "seed-pool", units: PERC_FUEL_POOL_TOTAL } : null;
    return { kind: "launch", units: PERC_FUEL_POOL_TOTAL };
  }
  if (!s.marketOpen) return null;
  if (s.usdc >= 1_000_000n && s.lamports >= PERC_FUEL_MAX_FEE) return { kind: "deposit", units: s.usdc };
  if (s.kind !== "pool" && s.deposited > s.locked && s.deposited - s.locked >= 1_000_000n && s.lamports >= PERC_FUEL_MAX_FEE) return { kind: "order", units: s.deposited - s.locked };
  return null;
}
/** The smallest amount of PERC worth a transaction: 10,000 PERC. */
export const PERC_FUEL_MIN_PERC = 10_000_000_000n;
export type PercFuelPercStep = { kind: "collect" | "burn" | "deposit" | "order"; units: bigint };
/**
 * The next thing a Meteora coin's wallet does. Its fees are PERC and never leave PERC: collected, then burned, or
 * deposited as margin and put into the chosen position. Nothing is swapped and nothing is paid to anyone.
 */
export function percFuelPercNext(s: { enabled: boolean; confirmed: boolean; unsettled: boolean; kind: "burn" | "market"; lamports: bigint; waiting: bigint; perc: bigint; marketOpen: boolean; deposited: bigint; locked: bigint }): PercFuelPercStep | null {
  if (!s.enabled || !s.confirmed || s.unsettled || s.lamports < PERC_FUEL_MAX_FEE) return null;
  if (s.waiting >= PERC_FUEL_MIN_PERC) return { kind: "collect", units: s.waiting };
  if (s.kind === "burn") return s.perc > 0n ? { kind: "burn", units: s.perc } : null;
  if (!s.marketOpen) return null;
  if (s.perc >= PERC_FUEL_MIN_PERC) return { kind: "deposit", units: s.perc };
  const free = s.deposited - s.locked;
  return free >= PERC_FUEL_MIN_PERC / 10n ? { kind: "order", units: free } : null;
}
/** Why a Meteora coin cannot take this fee plan, or null: only burn, or a listed open market margined in PERC. */
export function percFuelPercProblem(p: PercFuelPlan | null, m: { address: string; open: boolean; maxLeverage: number; coin: string } | null, perc: string): string | null {
  if (!p) return "Choose what this coin’s fees do.";
  if (p.kind === "burn") return null;
  if (p.kind !== "market") return "A Meteora coin’s fees can burn PERC or fund a position on a PERC-margined market.";
  if (!m || m.address !== p.market || !m.open) return "Choose an open PERC market.";
  if (m.coin !== perc) return "Choose a market that is margined in PERC: this coin’s fees are PERC.";
  return p.leverage > m.maxLeverage ? "Choose leverage within this market’s limit." : null;
}
/** Bound new orders by available margin and the pool's actual fill limit. Keep a fifth for spread/fees. */
export function percFuelOrderSize(free: bigint, price: bigint, leverage: number, maxFill: bigint): bigint {
  if (free <= 0n || price <= 0n || maxFill <= 0n || ![2,5,10,20,100].includes(leverage)) return 0n;
  const qty = free * BigInt(leverage) * 800_000n / price;
  return qty > maxFill ? maxFill : qty;
}