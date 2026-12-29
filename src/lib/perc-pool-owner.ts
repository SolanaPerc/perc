/**
 * Who owns a market's pool. Pure. Ownership comes from two records only: the vault list below (each entry was
 * checked against Solana by `confirmPercVaultPool` before its market was listed, and is tested equal to the
 * builders' record) and the owner written inside the pool account when Solana has been read. A ticker or a
 * display name never decides it.
 */
import { PERC_VAULT_LIVE } from "./perc-vault";

/** Shared vaults whose pool the site lists. `address` is the vault's own signing address, the owner Solana shows on the pool. */
export const PERC_VAULT_POOLS = [
  { vault: "9euC1pbQ4iHmyv3KYqfvDQ2Loj93HAsToPbxZgSQKcrK", address: "6b7RctfVeRmcsjetmAKfTYH1eaBSVmLniQk6nLfDmhVL", market: "4hEopW7M3V1czUtAHQHL5rQL5o89ntCbNtZdMUKbBJ1Y", pool: "5StdD8CopQAemjzf86EQoe6ptFHSNi1xWJLy35FPYV2x", open: PERC_VAULT_LIVE },
] as const;
export type PercVaultPool = { vault: string; address: string; market: string; pool: string; open: boolean };

export type PercPoolOwnership =
  /** The pool is the launcher's own account. `confirmed` when Solana's pool account names that wallet now. */
  | { kind: "launcher"; owner: string; confirmed: boolean }
  /** The pool belongs to a shared vault's address. `confirmed` when Solana's pool account names that address now. */
  | { kind: "vault"; owner: string; vault: string; open: boolean; confirmed: boolean }
  /** The records and Solana disagree, or the market has no pool: nothing is said about who owns it. */
  | { kind: "unknown"; reason: string };

/**
 * `chainOwner` is the owner read from the pool account just now; null or undefined when Solana was not read. With
 * no reading the saved record stands, marked unconfirmed. A reading that contradicts the record wins nothing: the
 * answer is "unknown", so no page offers a deposit or names an owner on a mismatch.
 */
export function percPoolOwnership(m: { market: string; launcher: string; pool: { account: string } | null }, chainOwner?: string | null, vaults: readonly PercVaultPool[] = PERC_VAULT_POOLS): PercPoolOwnership {
  if (!m.pool) return { kind: "unknown", reason: "This market has no listed pool." };
  const byPool = vaults.find((v) => v.pool === m.pool!.account), byMarket = vaults.find((v) => v.market === m.market);
  if (byPool || byMarket) {
    const v = byPool ?? byMarket!;
    if (!byPool || !byMarket || byPool !== byMarket) return { kind: "unknown", reason: "The vault record and the listed pool do not match." };
    if (chainOwner != null && chainOwner !== v.address) return { kind: "unknown", reason: "Solana shows a different owner than the vault record." };
    return { kind: "vault", owner: v.address, vault: v.vault, open: v.open, confirmed: chainOwner === v.address };
  }
  if (chainOwner != null && chainOwner !== m.launcher) return { kind: "unknown", reason: "Solana shows an owner that is neither the launcher nor a listed vault." };
  return { kind: "launcher", owner: m.launcher, confirmed: chainOwner === m.launcher };
}

/** What a visitor who is not the owner can do with the pool, in words. `wallet` is the connected wallet, if any. */
export function percPoolAccess(o: PercPoolOwnership, wallet: string | null): { label: string; deposit: string; withdraw: string; manage: "vault" | "market" | null } {
  if (o.kind === "vault") return o.open
    ? { label: "Shared vault", deposit: "Any wallet, up to the vault’s limit, for shares.", withdraw: "Your shares at the vault’s value then, only from capital the engine reports as free.", manage: "vault" }
    : { label: "Shared vault · closed", deposit: "No deposits are taken.", withdraw: "Existing shares follow the vault’s own terms.", manage: "vault" };
  if (o.kind === "launcher") return wallet === o.owner
    ? { label: "Your pool", deposit: "From this wallet, on the market’s page.", withdraw: "Whatever is not backing open positions or losses.", manage: "market" }
    : { label: "Launcher only", deposit: "Only the launcher’s wallet funds this pool.", withdraw: "Only the launcher’s wallet.", manage: null };
  return { label: "Not confirmed", deposit: "Not offered while ownership is unconfirmed.", withdraw: "Not offered while ownership is unconfirmed.", manage: null };
}
