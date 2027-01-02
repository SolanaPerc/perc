/**
 * Reading the farm program's two records from their raw account bytes (layout in programs/perc-farm-solana/README.md).
 * Pure: bytes that are not exactly such a record read as null, so a page shows nothing rather than a guess.
 */
import { PERC_SLOT_MS } from "./perc-slot";

export type PercFarmRecord = Readonly<{ sponsor: Uint8Array; id: bigint; budget: bigint; start: bigint; end: bigint; denominator: bigint; outstanding: bigint; reserve: bigint; closed: boolean }>;
export type PercFarmPositionRecord = Readonly<{ farm: Uint8Array; owner: Uint8Array; stake: bigint }>;

const tag = (bytes: Uint8Array, text: string) => [...text].every((ch, i) => bytes[i] === ch.charCodeAt(0));
const word = (bytes: Uint8Array, at: number) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getBigUint64(at, true);

export function percFarmRead(bytes: Uint8Array): PercFarmRecord | null {
  if (bytes.length !== 97 || !tag(bytes, "PERCFARM") || bytes[96]! > 1) return null;
  const f = { sponsor: bytes.slice(8, 40), id: word(bytes, 40), budget: word(bytes, 48), start: word(bytes, 56), end: word(bytes, 64), denominator: word(bytes, 72), outstanding: word(bytes, 80), reserve: word(bytes, 88), closed: bytes[96] === 1 };
  // The same consistency rules the program applies before it trusts a record.
  if (f.start >= f.end || f.budget === 0n || f.reserve > f.budget || f.outstanding > f.denominator || (f.closed && f.outstanding + f.reserve !== 0n)) return null;
  return f;
}

export function percFarmPositionRead(bytes: Uint8Array): PercFarmPositionRecord | null {
  if (bytes.length !== 80 || !tag(bytes, "PERCPOS1")) return null;
  const stake = word(bytes, 72);
  return stake === 0n ? null : { farm: bytes.slice(8, 40), owner: bytes.slice(40, 72), stake };
}

/** Where a round stands at a slot: joining is open before the start, rewards build until the end. */
export function percFarmPhase(farm: Pick<PercFarmRecord, "start" | "end" | "closed">, slot: bigint): "joining" | "running" | "ended" | "closed" {
  return farm.closed ? "closed" : slot < farm.start ? "joining" : slot < farm.end ? "running" : "ended";
}

/**
 * The farm program that ran on Solana mainnet from 28 Dec 2026 and is now closed. `upgradeAuthority` is the wallet that
 * could replace and close it. `sha256` is of the 96,232 bytes read back from Solana after the deploy.
 */
export const PERC_FARM_PROGRAM = "5D5L4tTaPFKjdQvvg3gc7T3ib2T7f1YLP4kXcTGtYnsT";
export const PERC_FARM_DEPLOY = { program: PERC_FARM_PROGRAM, programData: "GRXpTkhh3yYrjWC1hDq4e5aknNhJdRorKqa2NBMPM66m", bytes: 96_232, sha256: "71e1048821eef842d72266d6a78822558711089dc3764feb06c80552395f326d", signature: "LC3BMZNLEvoPfVWUakjHDv9qEwSnrw5bVA1v4D9qnsFFzNf3fks5my9yAkMJj2NyJSKQWFz4PkBihpaxPW3hfPu", upgradeAuthority: "7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB" } as const;
/** Slots in an hour at the measured length of a slot. Real slots vary, so every time derived from this is an estimate and is labelled so. */
export const PERC_FARM_SLOTS_PER_HOUR = BigInt(Math.round(3_600_000 / PERC_SLOT_MS));

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** A 32-byte key as the text address wallets and explorers show. */
export function percBase58(bytes: Uint8Array): string {
  let n = 0n; for (const b of bytes) n = n * 256n + BigInt(b);
  let out = ""; while (n > 0n) { out = ALPHABET[Number(n % 58n)]! + out; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; out = "1" + out; }
  return out;
}

/** A length of slots in plain words, as an estimate. */
export function percFarmSpan(slots: bigint): string {
  if (slots <= 0n) return "now";
  const minutes = Number((slots * 60n) / PERC_FARM_SLOTS_PER_HOUR);
  return minutes < 90 ? `about ${Math.max(1, minutes)} min` : minutes < 48 * 60 ? `about ${Math.round(minutes / 60)} hours` : `about ${Math.round(minutes / 1440)} days`;
}

/** Rounds the public list shows at most. Anyone can open a round, so the list is bounded; a wallet's own rounds are added on top. */
export const PERC_FARM_SHOWN = 30;
/**
 * Which rounds a visitor is shown: the `shown` largest open budgets, plus every round the
 * connected wallet has a stake in, whatever its rank. `mine` are the farm addresses of that wallet's positions, read
 * on their own from Solana. A position whose round is not among `rounds` is returned in `orphans` so the page can say
 * so instead of hiding it. `hidden` counts the rounds left out.
 */
export function percFarmListFor<R extends { address: string; budget: string; closed: boolean }>(rounds: R[], mine: string[], shown = PERC_FARM_SHOWN): { rounds: R[]; hidden: number; orphans: string[] } {
  const ranked = [...rounds].sort((x, y) => (x.closed === y.closed ? (BigInt(y.budget) > BigInt(x.budget) ? 1 : BigInt(y.budget) < BigInt(x.budget) ? -1 : x.address < y.address ? -1 : 1) : x.closed ? 1 : -1));
  const own = new Set(mine), top = ranked.slice(0, shown), have = new Set(top.map((r) => r.address));
  const extra = ranked.filter((r) => own.has(r.address) && !have.has(r.address)), all = new Set(ranked.map((r) => r.address));
  // The wallet's own rounds come first, so a stake is never below thirty other rounds.
  const list = [...top.filter((r) => own.has(r.address)), ...extra, ...top.filter((r) => !own.has(r.address))];
  return { rounds: list, hidden: ranked.length - list.length, orphans: [...own].filter((a) => !all.has(a)).sort() };
}
