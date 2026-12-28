/**
 * The scripted demo round the /farms simulator plays. Everything here calls the pure model in perc-farm.ts:
 * no network, no wallet, no chain. The actors are labels inside this page, not accounts.
 */
import { PERC_UNITS, percFarmAmount, percFarmApply, percFarmDisplay, percFarmOpen, percFarmQuote, type Farm } from "./perc-farm";

export const PERC_FARM_YOU = "you", PERC_FARM_OTHERS = "others", PERC_FARM_SPONSOR = "sponsor";
/** Demo inputs. The round opens at slot 0, the actors enroll at slot 50, rewards run from slot 100 to slot 10,100. */
export const PERC_FARM_DEMO = {
  budget: "1000", others: "9000", stake: "1000", wallet: 5_000n * PERC_UNITS,
  opened: 0n, enroll: 50n, start: 100n, end: 10_100n,
} as const;

export type PercFarmInputs = { budget: string; others: string; stake: string };
export type PercFarmField = keyof PercFarmInputs;
export type PercFarmSetup =
  | { ok: true; farm: Farm; budget: bigint; others: bigint; stake: bigint }
  | { ok: false; field: PercFarmField; error: string };

const said = (e: unknown) => (e instanceof Error ? e.message : "That amount could not be read.");

/** A whole-PERC figure with thousands separators, for large legible numbers. */
export function percFarmPretty(n: bigint): string {
  const [whole = "0", fraction] = percFarmDisplay(n).split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (fraction ? "." + fraction : "");
}

/** A stake's share of the enrolled total as a percentage, floored to two decimals. */
export function percFarmShare(stake: bigint, total: bigint): string {
  if (total <= 0n) return "0%";
  const hundredths = (stake * 10_000n) / total, fraction = (hundredths % 100n).toString().padStart(2, "0").replace(/0+$/, "");
  return (hundredths / 100n).toString() + (fraction ? "." + fraction : "") + "%";
}

/** Reads the three editable inputs and enrolls the simulated actors before the cutoff. Never throws. */
export function percFarmSetup(inputs: PercFarmInputs, wallet: bigint = PERC_FARM_DEMO.wallet): PercFarmSetup {
  const read = (field: PercFarmField): bigint | string => { try { return percFarmAmount(inputs[field]); } catch (e) { return said(e); } };
  const budget = read("budget"), others = read("others"), stake = read("stake");
  if (typeof budget === "string") return { ok: false, field: "budget", error: budget };
  if (budget === 0n) return { ok: false, field: "budget", error: "The reward budget must be above zero." };
  if (typeof others === "string") return { ok: false, field: "others", error: others };
  if (typeof stake === "string") return { ok: false, field: "stake", error: stake };
  if (stake === 0n) return { ok: false, field: "stake", error: "Your stake must be above zero." };
  if (stake > wallet) return { ok: false, field: "stake", error: `The simulated wallet holds ${percFarmPretty(wallet)} PERC.` };
  try {
    const d = PERC_FARM_DEMO;
    let farm = percFarmOpen({ sponsor: PERC_FARM_SPONSOR, budget, start: d.start, end: d.end }, d.opened);
    if (others > 0n) farm = percFarmApply(farm, { kind: "join", owner: PERC_FARM_OTHERS, amount: others }, d.enroll).farm;
    farm = percFarmApply(farm, { kind: "join", owner: PERC_FARM_YOU, amount: stake }, d.enroll).farm;
    return { ok: true, farm, budget, others, stake };
  } catch (e) {
    return { ok: false, field: "others", error: said(e) };
  }
}

/** The rest of the script once you are out: the other stakers exit at the end, then the sponsor reclaims. */
export function percFarmClose(farm: Farm) {
  const slot = farm.end > farm.slot ? farm.end : farm.slot;
  let next = farm, othersReward = 0n, othersPrincipal = 0n;
  if (next.positions.has(PERC_FARM_OTHERS)) {
    const r = percFarmApply(next, { kind: "exit", owner: PERC_FARM_OTHERS }, slot);
    othersReward = r.reward; othersPrincipal = r.principalReturned; next = r.farm;
  }
  const r = percFarmApply(next, { kind: "reclaim", owner: PERC_FARM_SPONSOR }, slot);
  return { farm: r.farm, slot, othersReward, othersPrincipal, sponsorRefund: r.sponsorRefund };
}

/** What exiting at `slot` would return, and where the budget would end up if the others stay to the end. Hypothetical. */
export function percFarmOutlook(farm: Farm, slot: bigint) {
  const at = slot < farm.slot ? farm.slot : slot;
  const quote = percFarmQuote(farm, PERC_FARM_YOU, at);
  const full = percFarmQuote(farm, PERC_FARM_YOU, farm.end > at ? farm.end : at).reward;
  const close = percFarmClose(percFarmApply(farm, { kind: "exit", owner: PERC_FARM_YOU }, at).farm);
  return { slot: at, ...quote, full, denominator: farm.denominator, othersReward: close.othersReward, sponsorRefund: close.sponsorRefund };
}
