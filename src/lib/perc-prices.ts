/**
 * The prices a PERC screen can show, and what each one is used for. Pure. One list, so the same name never means two
 * things on two screens and a display price is never described as the price an order is checked or filled at.
 */
export type PercPriceKind = { id: "market" | "feed" | "quote" | "sent" | "instant" | "chart"; name: string; what: string; /** Whether the engine or the site uses it to check, price or liquidate anything. */ decides: boolean };
export const PERC_PRICE_KINDS: readonly PercPriceKind[] = [
  { id: "market", name: "Market price", decides: true, what: "The price the engine has stored for this market on Solana. Margin, the liquidation estimate and the order preview are worked out from it. It follows the price feed, moving at most one step per update, so the two can differ." },
  { id: "feed", name: "Price feed", decides: true, what: "The price account this market follows on Solana, shown with the age of its last update. The pool quotes around it, and orders wait while it is older than the market allows. A market on PERC’s own posted price gets a fresh post inside each order instead." },
  { id: "quote", name: "Pool’s quote", decides: true, what: "What the pool would fill your order at, read from a rehearsal with nothing signed or sent. The real fill is the pool’s quote when your transaction lands, inside the limit you chose." },
  { id: "sent", name: "Market price in the trade list", decides: false, what: "A confirmed order records its side, its size and the market price the pool was asked at. It is not the exact fill price, which is not a field of the transaction." },
  { id: "chart", name: "Chart", decides: false, what: "Candles are built from the feed prices PERC recorded for this market, about once a minute, plus the newest feed reading. Markers are confirmed transactions. Nothing is drawn between readings that was not read." },
  { id: "instant", name: "Live price on the home cards", decides: false, what: "For the largest coins the home cards follow the newest trade or bid and ask midpoint of a public reference market, so the number moves every second. It is for display only: no order is checked, priced, paused or filled by it, and the card states the Solana price beside it." },
];
