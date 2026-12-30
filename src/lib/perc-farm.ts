/**
 * Offline model for one isolated PERC farm. No RPC, wallet or market exposure.
 * All quantities are base units. A slot is a Solana slot, not a second.
 * The Lean model in programs/perc-farm specifies the two floors in this order.
 */
/** The farm program ran on Solana mainnet from 28 Dec 2026 and is closed (`perc-farm-chain.ts`); this file stays the offline model of one round. */
export const PERC_FARM_LIVE = false;
export const PERC_UNITS = 1_000_000n;
const MAX = (1n << 64n) - 1n;

function u64(n: bigint, name: string, positive = false) {
  if (typeof n !== "bigint" || n > MAX || n < (positive ? 1n : 0n))
    throw new RangeError(name + (positive ? " must be a positive u64." : " must be a u64."));
  return n;
}

export function percFarmAmount(raw: string): bigint {
  const text = raw.trim();
  if (!/^\d{1,14}(?:\.\d{1,6})?$/.test(text))
    throw new RangeError("Enter a PERC amount with up to six decimal places.");
  const [whole, fraction = ""] = text.split(".");
  return u64(BigInt(whole!) * PERC_UNITS + BigInt(fraction.padEnd(6, "0")), "Amount");
}

export function percFarmDisplay(n: bigint): string {
  u64(n, "Amount");
  const fraction = (n % PERC_UNITS).toString().padStart(6, "0").replace(/0+$/, "");
  return (n / PERC_UNITS).toString() + (fraction ? "." + fraction : "");
}

export type FarmTerms = Readonly<{ sponsor: string; budget: bigint; start: bigint; end: bigint }>;

export function percFarmReward(
  budget: bigint, stake: bigint, total: bigint, start: bigint, duration: bigint, slot: bigint,
): bigint {
  for (const n of [budget, stake, total, start, duration, slot]) u64(n, "Reward input");
  if (total === 0n || duration === 0n || slot <= start) return 0n;
  if (stake > total) throw new RangeError("Stake exceeds the enrolled total.");
  const allocation = (budget * stake) / total;
  const elapsed = slot - start;
  return (allocation * (elapsed < duration ? elapsed : duration)) / duration;
}

export type Farm = Readonly<FarmTerms & {
  slot: bigint;
  denominator: bigint;
  principal: bigint;
  reserve: bigint;
  paid: bigint;
  refunded: bigint;
  closed: boolean;
  positions: ReadonlyMap<string, bigint>;
}>;

export type FarmAction =
  | { kind: "join"; owner: string; amount: bigint }
  | { kind: "exit"; owner: string }
  | { kind: "reclaim"; owner: string };

export type FarmReceipt = Readonly<{
  farm: Farm;
  principalReturned: bigint;
  reward: bigint;
  sponsorRefund: bigint;
}>;

/** The simulator assumes the sponsor has already transferred the budget to escrow. */
export function percFarmOpen(terms: FarmTerms, slot: bigint): Farm {
  u64(slot, "Slot");
  u64(terms.budget, "Budget", true);
  u64(terms.start, "Start"); u64(terms.end, "End");
  if (!terms.sponsor.trim() || slot >= terms.start || terms.start >= terms.end)
    throw new RangeError("Supply a sponsor, future start and later end.");
  return {
    ...terms, slot, denominator: 0n, principal: 0n, reserve: terms.budget,
    paid: 0n, refunded: 0n, closed: false, positions: new Map(),
  };
}

/** A quote assumes no further changes before the enrollment cutoff. */
export function percFarmQuote(farm: Farm, owner: string, slot: bigint) {
  if (u64(slot, "Slot") < farm.slot) throw new RangeError("Cannot go back in time.");
  const principal = farm.positions.get(owner);
  if (principal === undefined) throw new Error("No open position.");
  const reward = percFarmReward(farm.budget, principal, farm.denominator, farm.start, farm.end - farm.start, slot);
  return { principal, reward, total: u64(principal + reward, "Payout") };
}

/** Pure transition. The caller supplies a simulated signer identity and monotonically increasing slot.
 * No on-chain custody, Solana account ownership or token transfer is implied by this model.
 */
export function percFarmApply(farm: Farm, action: FarmAction, slot: bigint): FarmReceipt {
  if (farm.closed) throw new Error("This round is closed.");
  if (!action.owner.trim()) throw new Error("Supply a position owner.");
  if (u64(slot, "Slot") < farm.slot) throw new RangeError("Cannot go back in time.");
  const positions = new Map(farm.positions);
  const next = { ...farm, positions, slot };
  let principalReturned = 0n, reward = 0n, sponsorRefund = 0n;
  switch (action.kind) {
    case "join":
      if (slot >= farm.start) throw new Error("Enrollment has ended.");
      if (positions.has(action.owner)) throw new Error("Exit the existing position before joining again.");
      u64(action.amount, "Stake", true);
      next.principal += action.amount;
      u64(next.principal + next.reserve, "Escrow");
      next.denominator += action.amount;
      positions.set(action.owner, action.amount);
      break;
    case "exit": {
      const quote = percFarmQuote(farm, action.owner, slot);
      if (quote.reward > farm.reserve || quote.principal > farm.principal)
        throw new Error("Inconsistent escrow balances.");
      principalReturned = quote.principal;
      reward = quote.reward;
      positions.delete(action.owner);
      next.principal -= principalReturned;
      if (slot < farm.start) next.denominator -= principalReturned;
      next.reserve -= reward;
      next.paid += reward;
      break;
    }
    case "reclaim":
      if (action.owner !== farm.sponsor) throw new Error("Only the original sponsor can reclaim.");
      if (slot < farm.end || farm.principal !== 0n || positions.size)
        throw new Error("Wait until the round ends and every participant exits.");
      sponsorRefund = farm.reserve;
      next.refunded += sponsorRefund;
      next.reserve = 0n;
      next.closed = true;
      break;
    default:
      throw new Error("Unknown farm action.");
  }
  if (next.paid + next.reserve + next.refunded !== next.budget)
    throw new Error("Reward budget mismatch.");
  return { farm: next, reward, principalReturned, sponsorRefund };
}
