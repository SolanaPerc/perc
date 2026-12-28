/**
 * The PERC coin as Solana shows it. Pure. A mint account read from the chain says how many coins exist and whether
 * any key can still mint or freeze them; nothing here is assumed when the account was not read.
 */
export type PercMint = { supply: bigint; decimals: number; canMint: boolean; canFreeze: boolean };
/** Reads a classic token mint account (82 bytes): supply, decimals, and whether a mint or freeze key is still set. */
export function percMintRead(bytes: Uint8Array | null | undefined): PercMint | null {
  if (!bytes || bytes.length < 82) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), mint = v.getUint32(0, true), freeze = v.getUint32(46, true);
  if (bytes[45] !== 1 || mint > 1 || freeze > 1) return null;
  return { supply: v.getBigUint64(36, true), decimals: bytes[44]!, canMint: mint === 1, canFreeze: freeze === 1 };
}
/** Whole coins with thousands separators, dropping the decimals: a headline figure, not an amount to pay with. */
export function percWholeCoins(units: bigint, decimals: number): string {
  return (units / 10n ** BigInt(decimals)).toLocaleString("en-US");
}
/** Where PERC can be bought or sold outside PERC's own pages. Links only: the site quotes no price from them. */
export const percVenues = (mint: string, pool: string) => [
  { name: "Raydium", what: "The coin's own pool against SOL", href: `https://raydium.io/swap/?inputMint=sol&outputMint=${mint}` },
  { name: "Jupiter", what: "Routes across Solana exchanges", href: `https://jup.ag/swap/SOL-${mint}` },
  { name: "GeckoTerminal", what: "Pool chart and trades", href: `https://www.geckoterminal.com/solana/pools/${pool}` },
  { name: "Solscan", what: "The coin's account on Solana", href: `https://solscan.io/token/${mint}` },
] as const;
