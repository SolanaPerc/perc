/**
 * What PERC's monitor says about the beta market. Pure. The monitor writes one public file; this turns it into one of
 * three states. "protected" needs everything to be right: the known form, a time that is neither old nor in the future,
 * nothing to report, our market by its address, open, with a usable feed. A file that is missing, damaged or too old is
 * "unknown". Neither of the other two states ever opens anything.
 */
export type PercBetaHealth = { state: "protected" | "not protected" | "unknown"; /** When the monitor wrote it, unix seconds. */ at: number | null; why: string };
const SCHEMA = "perc-health-public/v1";
/** The monitor's clock may be this many seconds ahead of ours; a file may never call itself valid for longer than the second number. */
const AHEAD = 30, LONGEST = 300;

export function percBetaHealth(file: unknown, market: string, now: number): PercBetaHealth {
  const unknown = (why: string, at: number | null = null): PercBetaHealth => ({ state: "unknown", at, why });
  if (typeof file !== "object" || file === null) return unknown("no report");
  const f = file as Record<string, unknown>, at = f["at"], valid = f["validSeconds"];
  if (f["schema"] !== SCHEMA || typeof at !== "number" || !Number.isFinite(at) || typeof valid !== "number" || !(valid > 0)) return unknown("a report of an unknown form");
  if (at > now + AHEAD) return unknown("a report from the future", at);
  if (now - at > Math.min(valid, LONGEST)) return unknown("the last report is too old", at);
  if (f["status"] !== "ok" && f["status"] !== "attention") return unknown("the monitor itself does not know", at);
  const m = Array.isArray(f["markets"]) ? (f["markets"] as unknown[]).find((x): x is Record<string, unknown> => typeof x === "object" && x !== null && (x as Record<string, unknown>)["address"] === market) : undefined;
  if (!m) return unknown("the report does not name this market", at);
  if (m["status"] !== "open") return { state: "not protected", at, why: "the market is not open" };
  if (m["feedUsable"] !== true) return { state: "not protected", at, why: "the price feed is not usable" };
  if (f["status"] !== "ok") return { state: "not protected", at, why: "the monitor asks for attention" };
  return { state: "protected", at, why: "the monitor found nothing wrong at its last check" };
}
