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
  { id: "chart", name: "Chart", decides: false, what: "Earlier candles are built from the feed prices PERC recorded for this market, about once a minute. For the largest coins the newest candle follows the coin’s live market price, and the price orders settle at is drawn as its own dashed line; for other coins it follows the price feed’s newest reading. Markers are confirmed transactions. No candle decides an order." },
  { id: "instant", name: "Live price on charts and home cards", decides: false, what: "For the largest coins this follows the newest trade or bid and ask midpoint of a public reference market or, where that cannot be reached, the coin’s own trading pool on Solana, so the number keeps moving. It is for display only: no order is checked, priced, paused or filled by it, and the price orders settle at is stated beside it with its age." },
];

/** The same prices under the names the trading screen prints beside them, in the order they stand there. The facts are those of the list above; only this screen's names and what its chart opens on differ. */
export const PERC_SCREEN_PRICES: readonly Omit<PercPriceKind, "decides">[] = [
  { id: "instant", name: "Live reference price", what: "For the largest coins, the newest trade or the bid and ask midpoint of a public reference market, so the large number moves every second. It is for display only: no order is checked, priced, paused or filled by it. Without it the large number is the oracle price, and says so." },
  { id: "feed", name: "Oracle price", what: "The price account this market follows on Solana, with the age of its last update. The pool quotes around it, and orders wait while it is older than the market allows. A market on a price PERC posts itself gets a fresh post inside each order instead." },
  { id: "market", name: "Mark price", what: "The price the engine has stored for this market. Margin, the liquidation estimate and the order preview are worked out from it. It follows the oracle price, moving at most one step per update, so the two can differ." },
  { id: "quote", name: "Pool quote", what: "The best price the pool gives on each side now. A rehearsal, with nothing signed or sent, shows what it would fill your own size at. The real fill is the pool’s quote when your transaction lands, inside the limit you chose." },
  { id: "chart", name: "Chart", what: "For a large coin it opens on the reference market’s candles; “On PERC” draws the oracle prices PERC recorded for this market, about once a minute, with this market’s own orders as arrows. Every other market is drawn from those records. Nothing is drawn between readings that was not read." },
  { id: "sent", name: "Market price in the trade lists", what: "The market price a confirmed order was sent at. It is not the exact fill price, which is not a field of the transaction." },
];
