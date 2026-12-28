/**
 * Rules of the upstream tracker (`scripts/perc-upstream/track.ts`). Pure. PERC's mainnet engine was built from one
 * revision of percolator-lean and can never be upgraded; the tracker lists what upstream changed since. It sorts
 * commits by their titles only: a flag is a prompt to read a diff, never a statement that PERC's programs are affected.
 */
import { PERC_MAINNET_PROGRAMS } from "./perc-mainnet";

export const PERC_UPSTREAM_REPO = "aeyakovenko/percolator-lean";
export const PERC_DEPLOYED_REVISION = "a0f07682dd3add187260e7fa8e16fa7c1adcffb2";
export const PERC_DEPLOYED_REVISION_DATE = "2026-12-18";
/** Each deployed program and the file upstream now builds for the same role. */
export const PERC_DEPLOYED_PROGRAMS = [
  { name: "core", upstreamFile: "percolator.so", address: PERC_MAINNET_PROGRAMS.core.address, sha256: PERC_MAINNET_PROGRAMS.core.elf },
  { name: "adapter", upstreamFile: "oracle_adapter.so", address: PERC_MAINNET_PROGRAMS.adapter.address, sha256: PERC_MAINNET_PROGRAMS.adapter.elf },
  { name: "matcher", upstreamFile: "propamm.so", address: PERC_MAINNET_PROGRAMS.matcher.address, sha256: PERC_MAINNET_PROGRAMS.matcher.elf },
] as const;
/** Title prefixes that name code PERC's deployed programs were built from. */
export const PERC_DEPLOYED_AREAS = ["core", "oracle", "propamm", "matchers", "vault", "layout"] as const;
const WATCH = /\b(fix|fixes|fixed|bug|drain|drained|exploit|unsound|overflow|underflow|refuse[sd]?|reject[sd]?|must not|cannot|never|wrong|missing check|checks? the|signer|owner|authority|frozen|steal|theft|insolven|liquidat)/i;

/** The part of a commit title before its first colon or comma, lower-cased and without spaces; "other" when there is none. */
export function percUpstreamArea(title: string): string {
  const m = /^([A-Za-z][A-Za-z0-9_. ]{0,40}?)[:,]/.exec(title);
  return m?.[1] ? m[1].trim().toLowerCase().replace(/\s+/g, "") : "other";
}
/** Whether a commit's title names deployed code, and whether it also reads like a fix. Titles only. */
export function percUpstreamClassify(title: string): { area: string; touchesDeployed: boolean; watch: boolean } {
  const area = percUpstreamArea(title);
  const touchesDeployed = PERC_DEPLOYED_AREAS.some((d) => area.startsWith(d));
  return { area, touchesDeployed, watch: touchesDeployed && WATCH.test(title) };
}
