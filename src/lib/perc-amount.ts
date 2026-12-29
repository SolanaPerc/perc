/**
 * Reading an amount a visitor typed. Pure. The engine counts every coin it accepts in millionths, so an amount is
 * turned into whole millionths with integer arithmetic only: nothing is rounded, guessed or passed through a
 * floating-point number. Text that is not a plain amount comes back with the reason, so the page can say it.
 */
const UNIT = 1_000_000n;
export const PERC_AMOUNT_PLACES = 6, PERC_AMOUNT_DIGITS = 12;
export type PercAmount = { ok: true; units: bigint } | { ok: false; /** True when nothing was typed: no message is due. */ empty: boolean; why: string };
const no = (why: string, empty = false): PercAmount => ({ ok: false, empty, why });

/** A typed amount as millionths, or why it cannot be read. Commas are accepted only as thousands separators in full groups of three. */
export function percAmountRead(text: string): PercAmount {
  let t = text.trim();
  if (!t) return no("", true);
  if (/^[-−–]/.test(t)) return no("An amount cannot be negative.");
  if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(t)) t = t.replace(/,/g, "");
  else if (/^\d+,\d+$/.test(t)) return no("Use a dot for decimals, for example 1.5.");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return no("Enter a plain number, for example 12.5.");
  const [whole = "", frac = ""] = t.split(".");
  if (frac.length > PERC_AMOUNT_PLACES) return no(`At most ${PERC_AMOUNT_PLACES} decimal places. The amount is not rounded for you.`);
  const digits = whole.replace(/^0+(?=\d)/, "");
  if (digits.length > PERC_AMOUNT_DIGITS) return no("That is more than this page can take in one amount.");
  const units = BigInt(digits || "0") * UNIT + BigInt(frac.padEnd(PERC_AMOUNT_PLACES, "0") || "0");
  return units > 0n ? { ok: true, units } : no("Enter an amount above zero.");
}
/** Millionths as plain text for an input: no separators, no trailing zeros, exactly what `percAmountRead` reads back. */
export function percAmountText(units: bigint): string {
  if (units <= 0n) return "";
  const frac = (units % UNIT).toString().padStart(PERC_AMOUNT_PLACES, "0").replace(/0+$/, "");
  return `${units / UNIT}${frac ? `.${frac}` : ""}`;
}
