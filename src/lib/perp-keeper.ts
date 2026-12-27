/**
 * PERC's liquidation runner: which accounts it looks at and when it may act. Pure: no Solana library, no network.
 * The runner itself is `perp-keeper.server.ts`. Measured on a private chain with the mainnet builds (27 Dec 2026):
 * the engine's plain liquidation is accepted only once an account can no longer pay its loss, pays no fee and
 * charges the rest to the market's bad-debt buffer; a takeover is accepted from the liquidation margin on, pays the
 * liquidation fee and leaves the owner what remains.
 */
import { percReadPortfolio } from "./perp-trade";

/** Whether the runner is switched on and funded on mainnet. Pages quote this; it changes only at the owner's word. */
export const PERC_KEEPER_LIVE = true;
/** The runner's key is derived from the sealed mainnet seed with this tag. */
export const PERC_KEEPER_TAG = "perc-mainnet-keeper-v1";
/** The runner's public address on mainnet, derived from the sealed seed with that tag (scripts/perc-mainnet/keeper.ts prints it). */
export const PERC_KEEPER_WALLET = "Df8ZJ7PTKmrTwxLsDurw2osqZLzZbNUMgqjaFyoqVLrQ";
/** The closing order of a takeover accepts a price this far from the market price, in hundredths of a percent. */
export const PERC_KEEPER_SLIPPAGE_BPS = 100;
/** Below this many lamports the runner stops: it must always be able to pay the network fee of what it rehearsed. */
export const PERC_KEEPER_MIN_LAMPORTS = 2_000_000n;
/** The most a single runner transaction may cost in network fees, in lamports. */
export const PERC_KEEPER_MAX_FEE = 20_000n;
/** At most this many accounts are acted on in one pass. */
export const PERC_KEEPER_MAX_PER_PASS = 4;

export type PercKeeperTarget = { account: string; long: boolean; size: bigint };
/** Accounts with an open position in `market`, largest first, without the accounts in `skip` (the runner's own). */
export function percKeeperTargets(accounts: { address: string; data: Uint8Array }[], market: string, skip: readonly string[] = []): PercKeeperTarget[] {
  const out: PercKeeperTarget[] = [];
  for (const a of accounts) {
    if (skip.includes(a.address)) continue;
    const leg = percReadPortfolio(a.data)?.legs.find((l) => l.market === market);
    if (leg && leg.size > 0n) out.push({ account: a.address, long: leg.long, size: leg.size });
  }
  return out.sort((x, y) => (y.size > x.size ? 1 : y.size < x.size ? -1 : 0));
}

/** Why the runner may not send anything, or null. */
export function percKeeperProblem(s: { enabled: boolean; real: boolean; lamports: bigint; feeAccount: boolean }): string | null {
  if (!s.enabled) return "The liquidation runner is switched off.";
  if (!s.real) return "The liquidation runner only works on mainnet.";
  if (!s.feeAccount) return "The runner's wallet has no account for the margin coin, so it could not receive a liquidation fee.";
  if (s.lamports < PERC_KEEPER_MIN_LAMPORTS) return "The runner's wallet does not hold enough SOL for network fees.";
  return null;
}

/**
 * Whether a rehearsed takeover may be sent. `before` and `after` are the runner's deposited coins and the coins in
 * its wallet, in coin units; `open` says whether the rehearsal left the runner with a position. The runner never
 * keeps a position and never pays to liquidate: fee received minus the cost of closing must not be negative.
 */
export function percTakeoverProblem(r: { before: { deposited: bigint; wallet: bigint }; after: { deposited: bigint; wallet: bigint }; open: boolean }): string | null {
  if (r.open) return "The takeover would leave the runner holding a position.";
  const net = r.after.deposited + r.after.wallet - (r.before.deposited + r.before.wallet);
  return net < 0n ? "The takeover would cost the runner more than the liquidation fee pays." : null;
}

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** A transaction signature's bytes as the text Solana shows for it. */
export function percSignatureText(bytes: Uint8Array): string {
  let n = 0n; for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = ""; while (n > 0n) { out = ALPHABET[Number(n % 58n)]! + out; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; out = "1" + out; }
  return out;
}
