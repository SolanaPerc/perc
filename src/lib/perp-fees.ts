/** Permanent fee destinations for new PERC markets. No existing market is changed. */
export type PercFeeDestination = "dev" | "burn";

/** Keep false until the complete claim → buy → burn path is implemented and rehearsed. */
export const PERC_BURN_READY = false;
export const PERC_BURN_UNAVAILABLE = "Automatic PERC burn is not ready for launches yet. The fee claim, purchase and burn must pass their full rehearsal first. No fees will be redirected. Choose Dev to launch now.";

/** Allocation plan only, never a claim or payment. Fees remain integer USDC units. */
export function percFeeAllocation(destination: PercFeeDestination, fees: bigint) {
  if (fees < 0n) throw new Error("Trade fees cannot be negative.");
  return { dev: destination === "dev" ? fees : 0n, burn: destination === "burn" ? fees : 0n, team: 0n };
}

export function percFeeLaunchProblem(destination: PercFeeDestination): string | null {
  return destination === "burn" && !PERC_BURN_READY ? PERC_BURN_UNAVAILABLE : null;
}

export function percFeeDescription(destination: PercFeeDestination): string {
  return destination === "dev"
    ? "All trade fees go to your launch wallet. PERC takes no team share."
    : "Planned: all trade fees buy and burn PERC through a dedicated site-managed wallet. No dev or team share. The destination is fixed at launch; this is not a trustless on-chain wallet lock.";
}