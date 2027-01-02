/**
 * Shared vault and Fair Launch arithmetic. Pure. The same rules are stated and proved in Lean
 * (`programs/perc-vault`): shares and allocations are whole units, always rounded against the person acting.
 * No program on Solana is built from these rules (the open vault runs the engine author's own program, which differs: see programs/perc-vault/README.md); pages may show them as rules and as a calculator, never as a product
 * that takes deposits.
 */
/** True: the first shared vault is open on Solana mainnet and the site takes wallet-signed USDC deposits and withdrawals into it. Pages quote this. */
export const PERC_VAULT_LIVE = true;
/** The market backed by the first vault (`PERC_VAULT_FIRST` in `perc-vault-tx.ts`, tested equal); kept here so pages need no Solana library to name it. */
export const PERC_VAULT_FIRST_MARKET = "4hEopW7M3V1czUtAHQHL5rQL5o89ntCbNtZdMUKbBJ1Y";
/** Shares locked for good out of the first deposit, so the first depositor cannot inflate the share price to round later ones to zero. */
export const PERC_VAULT_LOCKED_SHARES = 1_000n;
export const PERC_VAULT_MIN_FIRST = 10_000_000n; // 10 coins at six decimals

export type PercVault = { shares: bigint; value: bigint };
/** Shares for a deposit, rounded down (Lean: `mint`, `mint_rounds_down`). */
export const percVaultMint = (amount: bigint, v: PercVault): bigint => (v.value > 0n ? (amount * v.shares) / v.value : 0n);
/** Coins for burned shares, rounded down (Lean: `payout`, `payout_rounds_down`). */
export const percVaultPayout = (shares: bigint, v: PercVault): bigint => (v.shares > 0n ? (shares * v.value) / v.shares : 0n);

export type PercVaultStep = { ok: true; vault: PercVault; shares: bigint; coins: bigint } | { ok: false; error: string };
/** A deposit: the first one locks a few shares for good; a later one that would mint no share is refused. */
export function percVaultDeposit(v: PercVault, amount: bigint): PercVaultStep {
  if (amount <= 0n) return { ok: false, error: "Enter an amount above zero." };
  if (v.shares === 0n) {
    if (v.value !== 0n) return { ok: false, error: "The vault holds coins without shares, so no deposit can be priced." };
    if (amount < PERC_VAULT_MIN_FIRST) return { ok: false, error: "The first deposit must be at least 10 coins." };
    return { ok: true, vault: { shares: amount, value: amount }, shares: amount - PERC_VAULT_LOCKED_SHARES, coins: amount };
  }
  const minted = percVaultMint(amount, v);
  if (minted <= 0n) return { ok: false, error: "That deposit is too small to receive a share." };
  return { ok: true, vault: { shares: v.shares + minted, value: v.value + amount }, shares: minted, coins: amount };
}
/** A withdrawal of shares at the vault's value now. */
export function percVaultWithdraw(v: PercVault, shares: bigint): PercVaultStep {
  if (shares <= 0n) return { ok: false, error: "Enter a number of shares above zero." };
  if (shares > v.shares - (v.shares > 0n ? PERC_VAULT_LOCKED_SHARES : 0n)) return { ok: false, error: "That is more shares than can be withdrawn." };
  const coins = percVaultPayout(shares, v);
  return { ok: true, vault: { shares: v.shares - shares, value: v.value - coins }, shares, coins };
}
/** A queued withdrawal pays the lower of the value when it was asked and when it is claimed, so waiting never gains. */
export const percVaultClaim = (shares: bigint, atRequest: PercVault, atClaim: PercVault): bigint => { const a = percVaultPayout(shares, atRequest), b = percVaultPayout(shares, atClaim); return a < b ? a : b; };

// ---------------------------------------------------------------- Fair Launch
export type PercRaise = { target: bigint; cap: bigint };
/** What a raise accepts in total: the commitments, at most the cap (Lean: `accepted`). */
export const percRaiseAccepted = (total: bigint, cap: bigint): bigint => (total < cap ? total : cap);
export type PercRaiseOutcome = { funded: boolean; total: bigint; accepted: bigint; rows: { committed: bigint; charged: bigint; refunded: bigint }[]; /** Accepted coins no allocation claimed because of rounding; they stay in the pool for everyone. */ dust: bigint };
/**
 * Settles a raise. Under the target everyone is refunded in full. At or over it, each commitment is charged the same
 * ratio, rounded down, and the rest is refunded (Lean: `charged`, `charged_add_refund`, `allocations_within_cap`).
 */
export function percRaiseSettle(raise: PercRaise, commitments: readonly bigint[]): PercRaiseOutcome {
  const total = commitments.reduce((n, c) => n + (c > 0n ? c : 0n), 0n), funded = total > 0n && total >= raise.target, accepted = funded ? percRaiseAccepted(total, raise.cap) : 0n;
  const rows = commitments.map((c) => { const committed = c > 0n ? c : 0n, charged = funded ? (committed * accepted) / total : 0n; return { committed, charged, refunded: committed - charged }; });
  return { funded, total, accepted, rows, dust: accepted - rows.reduce((n, r) => n + r.charged, 0n) };
}
/** Why a raise's terms are not acceptable, or null. */
export function percRaiseProblem(r: PercRaise): string | null {
  if (r.target <= 0n) return "The target must be above zero.";
  if (r.cap < r.target) return "The cap cannot be below the target.";
  return null;
}
/** The theorems behind these rules, by their names in the Lean source. */
export const PERC_VAULT_THEOREMS = [
  { name: "deposit_keeps_share_value", file: "Shares.lean", title: "A deposit never dilutes the other holders", claim: "After a deposit, the coins behind each share are at least what they were before." },
  { name: "withdrawal_keeps_share_value", file: "Shares.lean", title: "A withdrawal never dilutes the holders who stay", claim: "After a withdrawal, the coins behind each remaining share are at least what they were before." },
  { name: "round_trip_gains_nothing", file: "Shares.lean", title: "Depositing and withdrawing at once gains nothing", claim: "Withdrawing the shares a deposit just minted never returns more than the deposit." },
  { name: "splitting_gains_nothing", file: "Shares.lean", title: "Splitting a withdrawal gains nothing", claim: "Two withdrawals at the same vault value never pay more than one withdrawal of the same shares." },
  { name: "payout_le_value", file: "Shares.lean", title: "A payout never exceeds the vault", claim: "Burning no more shares than exist never pays more coins than the vault holds." },
  { name: "charged_add_refund", file: "FairLaunch.lean", title: "Every committed coin is charged or refunded", claim: "What a person is charged plus what they get back is exactly what they committed." },
  { name: "missed_target_refunds_all", file: "FairLaunch.lean", title: "A missed target refunds everyone in full", claim: "When commitments stay under the target, each person's refund is their whole commitment." },
  { name: "allocations_within_cap", file: "FairLaunch.lean", title: "Allocations never exceed the cap", claim: "All accepted parts together are at most the raise's cap." },
  { name: "alloc_monotone", file: "FairLaunch.lean", title: "One ratio for everyone", claim: "A larger commitment is never allocated less than a smaller one in the same raise." },
] as const;
