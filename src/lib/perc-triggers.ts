/**
 * Limit, stop and take-profit orders for PERC accounts. Pure. The engine has no order book: every order fills at
 * once against a market's pool. A waiting order is therefore an instruction saved by the site, which looks at the
 * market price on a schedule and, when the price has crossed, sends an ordinary order from the person's own PERC
 * account through the same signer as every other account action. Only PERC accounts can have them, because only
 * there can the site sign; a connected wallet's key never leaves that wallet.
 */
import { percOrder, percWorstPrice, type PercPosition } from "./perp-trade";

export const PERC_TRIGGER_KINDS = ["limit", "stop", "take_profit"] as const;
export type PercTriggerKind = (typeof PERC_TRIGGER_KINDS)[number];
export const PERC_TRIGGER_WORDS: Record<PercTriggerKind, string> = { limit: "Limit", stop: "Stop", take_profit: "Take profit" };
/** How often the published site looks, in minutes; the price can move past a level and back between two looks. */
export const PERC_TRIGGER_EVERY_MINUTES = 5;
export const PERC_TRIGGER_MAX_OPEN = 10, PERC_TRIGGER_DAYS = 30, PERC_TRIGGER_MAX_TRIES = 3, PERC_TRIGGER_MAX_PER_PASS = 6;
/** How far from the market price a stop or take-profit may fill, in hundredths of a percent. A limit never fills past its own price. */
export const PERC_TRIGGER_EXIT_SLIPPAGE_BPS = 100;
/** A stop placed on the trade screen and sent by the runner filled with real money on mainnet on 28 Dec 2026 (run by hand from the site's own runner code, before the scheduled job was published). */
export const PERC_TRIGGER_PROVEN = true;
export const PERC_TRIGGER_RECEIPT = "26YDv1V9p5Z4LqJKr8cQzzXPqXQmUYJDzGQyv7PnnW1DojKjXvBDYbQAH1aV9J26gjH4oTotT5tnCBfkVijruPUc";
export type PercTrigger = { kind: PercTriggerKind; /** The order's side: true buys, false sells. */ long: boolean; qty: bigint; price: bigint };

/** Whether the market price has reached the order's level. A buy limit waits for a lower price, a sell stop for a lower price, and so on. */
export function percTriggerDue(t: PercTrigger, mark: bigint): boolean {
  if (mark <= 0n || t.price <= 0n) return false;
  const below = t.kind === "limit" ? t.long : t.kind === "stop" ? !t.long : t.long;
  return below ? mark <= t.price : mark >= t.price;
}
/** The worst price the order accepts when it is sent: its own price for a limit, a bounded distance from the market price for an exit. */
export const percTriggerWorst = (t: PercTrigger, mark: bigint): bigint => (t.kind === "limit" ? t.price : percWorstPrice(mark, t.long, PERC_TRIGGER_EXIT_SLIPPAGE_BPS));
/**
 * What to send when the order is due, given the position on Solana now. A stop or take-profit only ever reduces: with
 * no position on the other side it has nothing to do and ends; a larger one is cut to the position.
 */
export function percTriggerPlan(t: PercTrigger, position: PercPosition | null): { qty: bigint } | { end: string } {
  if (t.kind === "limit") return { qty: percOrder(t.long, t.qty, position).qty };
  if (!position || position.long === t.long) return { end: "The position this order was protecting is no longer open." };
  return { qty: t.qty > position.size ? position.size : t.qty };
}
/** Why an order cannot be saved, in words for the person placing it; null when it can. */
export function percTriggerProblem(t: PercTrigger, s: { mark: bigint; position: PercPosition | null; open: number }): string | null {
  if (t.qty <= 0n) return "Enter a size above zero.";
  if (t.price <= 0n) return "Enter a price above zero.";
  if (s.mark <= 0n) return "This market's price was not read, so the order was not saved.";
  if (s.open >= PERC_TRIGGER_MAX_OPEN) return `You can have ${PERC_TRIGGER_MAX_OPEN} waiting orders at a time. Cancel one first.`;
  if (percTriggerDue(t, s.mark)) return t.kind === "limit" ? `The market price is already ${t.long ? "at or below" : "at or above"} that price. Use an ordinary order to trade now.` : "The market price has already passed that level. Close the position with an ordinary order instead.";
  if (t.kind !== "limit") {
    if (!s.position) return "A stop or take-profit protects an open position, and this account has none on this market.";
    if (s.position.long === t.long) return `Your position is ${s.position.long ? "long" : "short"}, so its ${PERC_TRIGGER_WORDS[t.kind].toLowerCase()} must ${s.position.long ? "sell" : "buy"}.`;
  }
  return null;
}
/** The order in a sentence. */
export function percTriggerSay(t: PercTrigger, symbol: string, fmt: { qty: (v: bigint) => string; price: (v: bigint) => string }): string {
  const side = t.long ? "Buy" : "Sell", level = `$${fmt.price(t.price)}`;
  if (t.kind === "limit") return `${side} ${fmt.qty(t.qty)} ${symbol} when the price is ${t.long ? "at or below" : "at or above"} ${level}`;
  const below = t.kind === "stop" ? !t.long : t.long;
  return `${side} up to ${fmt.qty(t.qty)} ${symbol} to close when the price ${below ? "falls to" : "rises to"} ${level}`;
}
export type PercTriggerStatus = "open" | "sending" | "filled" | "cancelled" | "failed" | "expired" | "ended";
export const PERC_TRIGGER_STATUS_WORDS: Record<PercTriggerStatus, string> = { open: "Waiting", sending: "Being sent", filled: "Filled", cancelled: "Cancelled", failed: "Not filled", expired: "Expired", ended: "Ended" };
export type PercTriggerRow = { id: string; market: string; symbol: string; kind: PercTriggerKind; long: boolean; qty: string; price: string; status: PercTriggerStatus; createdAt: string; expiresAt: string; signature: string | null; note: string | null; settledAt: string | null };

/**
 * How a waiting order is kept and sent, for the trade screen and the orders page. Each line restates a rule of the
 * runner or a constant above; none promises a fill.
 */
export const PERC_TRIGGER_FACTS: readonly { title: string; text: string }[] = [
  { title: "Where it is kept", text: "In PERC’s own records, not on Solana. The engine has no order book, so nothing rests in a market and saving an order moves no money." },
  { title: "Who sends it", text: "The site’s runner, signing with your PERC account’s key, which the site holds. A connected wallet keeps its own key, so it cannot have waiting orders." },
  { title: "When it is looked at", text: `Every ${PERC_TRIGGER_EVERY_MINUTES} minutes, against the price feed after its freshness check. The price can pass your level and come back between two looks, and a sent order then needs Solana’s confirmation time. It is not immediate.` },
  { title: "At what price", text: `A limit is sent with its own price as the worst price. A stop or take-profit accepts a fill up to ${PERC_TRIGGER_EXIT_SLIPPAGE_BPS / 100}% from the market price at that moment, or does not fill.` },
  { title: "Reducing only", text: "A waiting order here carries no reduce-only setting. The site cuts a stop or take-profit to the position it reads from Solana just before sending, and ends the order if that position is gone or on the other side. A limit can open or add to a position." },
  { title: "When it ends", text: `After ${PERC_TRIGGER_DAYS} days, after ${PERC_TRIGGER_MAX_TRIES} sends that did not fill, when you cancel it, or when it fills. At most ${PERC_TRIGGER_MAX_OPEN} can wait per account.` },
  { title: "What has been shown", text: "One stop sent by the runner has filled with real money on Solana mainnet. A limit and a take-profit have not, and the delay between a level being reached and the order landing has not been measured." },
];
