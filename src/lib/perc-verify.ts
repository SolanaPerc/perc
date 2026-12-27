/**
 * Checking PERC's engine programs against their published fingerprints. Pure: it reads account bytes handed to it.
 * A Solana program account names a second account that holds the code; that account also says who may still change
 * the code. The fingerprint is the sha256 of the code bytes, the same number `solana program dump` plus `sha256sum` give.
 */
import { PERC_MAINNET_PROGRAMS } from "./perc-mainnet";

export const PERC_LOADER = "BPFLoaderUpgradeab1e11111111111111111111111";
export const PERC_VERIFY_PROGRAMS = [
  { key: "core", name: "Core", does: "Holds the money and enforces every market rule.", devnet: "6VQXXxrRcVPQbGTkY9qckiauKU2bAGcndA9ev97bLwrM", ...PERC_MAINNET_PROGRAMS.core },
  { key: "adapter", name: "Price link", does: "Passes the Pyth price to a market.", devnet: "He678eaLf4qjtsp79KoZJ9zXKBqobVvUcuAoJpYY87Ew", ...PERC_MAINNET_PROGRAMS.adapter },
  { key: "matcher", name: "Pool", does: "Quotes the pool's price for each order.", devnet: "2Ztf1nm23osPNSEBLzx2Ucn7ih3hwARFziPcZqjrNR7n", ...PERC_MAINNET_PROGRAMS.matcher },
] as const;

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes: Uint8Array): string {
  let n = 0n; for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = ""; while (n > 0n) { out = ALPHABET[Number(n % 58n)]! + out; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; out = "1" + out; }
  return out;
}
const tag = (d: Uint8Array) => (d[0] ?? 0) | ((d[1] ?? 0) << 8) | ((d[2] ?? 0) << 16) | ((d[3] ?? 0) << 24);

/** The address of the account holding a program's code, or null when the account is not a runnable program of the loader. */
export function percCodeAccountOf(a: { owner: string; executable: boolean; data: Uint8Array } | null): string | null {
  if (!a || a.owner !== PERC_LOADER || !a.executable || a.data.length !== 36 || tag(a.data) !== 2) return null;
  return base58(a.data.subarray(4, 36));
}
/** The code bytes and who may still change them (null: nobody, for good), or null when the account is not a code account. */
export function percCodeRead(a: { owner: string; data: Uint8Array } | null): { authority: string | null; code: Uint8Array } | null {
  if (!a || a.owner !== PERC_LOADER || a.data.length <= 45 || tag(a.data) !== 3) return null;
  const flag = a.data[12];
  if (flag !== 0 && flag !== 1) return null;
  return { authority: flag === 1 ? base58(a.data.subarray(13, 45)) : null, code: a.data.subarray(45) };
}
export const percHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
/** Why a program does not pass, or null: its code must hash to the published fingerprint and nobody may hold a key to change it. */
export function percVerifyProblem(r: { hash: string; expected: string; authority: string | null }): string | null {
  if (r.hash !== r.expected) return "The code on Solana does not match the published fingerprint.";
  if (r.authority !== null) return `The code can still be changed by ${r.authority}.`;
  return null;
}
