# The charts

The rules of the site's charts, as pure modules with tests. The page that draws them, the server that answers them and the
candle files are not in this repository.

## How far back a chart goes

[`src/lib/perc-past-file.ts`](../src/lib/perc-past-file.ts) holds the first day of each coin's candles:

| Coin | First day shown | The coin's first day of trading |
| --- | --- | --- |
| BTC | 23 September 2020 | no, older |
| BNB | 29 September 2020 | no, older |
| ETH | 6 October 2020 | no, older |
| XRP | 25 February 2021 | no, older |
| DOGE | 28 April 2021 | no, older |
| SOL | 4 June 2021 | no, older |
| SUI | 11 May 2023 | no, older |
| HYPE | 29 November 2024 | yes |
| PERC | 27 December 2026 | yes, for the first 180 days |

- **The last button says what it shows.** It is called "All" only where the chart begins on the coin's first day of trading.
  Anywhere else it is called "Max", and its words name the first day shown. A range longer than the chart is not offered, and
  neither is one that the candles do not fill.
- **No candle is made up.** A time in which nobody traded gets none, and the past ends where its last piece ends. An empty
  answer for a time in which the coin was traded counts as a failure and is asked for again.
- **Small candles reach less far:** 1 minute about 14 days, 5 minutes about 60 days, 15 minutes to 1 January 2026. Daily
  candles go back to the first day shown.
- **Volume begins on 1 September 2025,** except for HYPE. Before that only prices were recorded, so nothing is said about
  volume there, instead of a zero.
- **The PERC coin** is read from its pool's public history, which reaches 180 days. After 25 June 2027 its chart will no longer
  begin on the first day, and the button will then say "Max" by itself.

Nothing of the past is loaded until somebody looks back. Charts are for looking only: no order is priced or checked with them.

## How it moves

[`src/lib/perc-chart-motion.ts`](../src/lib/perc-chart-motion.ts) makes a dragged chart move as one picture:

- **Candles stand a whole number of screen pixels apart,** so each keeps its width and its gap while the chart moves.
- **The price scale stands still as long as what is in view fits it well.** When something stands more than a little beyond it, or
  uses less than three quarters of it, it goes to the exact fit in one step. So one high candle that comes into view and leaves it
  again does not move all the others.

## Where the rest is

| File | What it does |
| --- | --- |
| [`src/lib/perc-sizes.ts`](../src/lib/perc-sizes.ts) | Fourteen candle sizes made from six, the ranges, and which size a range is drawn in |
| [`src/lib/perc-past.ts`](../src/lib/perc-past.ts) | Loads the past in pieces and finds holes, for example after the computer slept |
| [`src/lib/perc-candles.ts`](../src/lib/perc-candles.ts) | Pages of older candles: the same address for every visitor |
| [`src/lib/perc-live-chart.ts`](../src/lib/perc-live-chart.ts) | Lays received trades over the history, and says how old a price is: "Live" only when it was confirmed within ten seconds |
| [`src/lib/perc-live-history.ts`](../src/lib/perc-live-history.ts) | One question at a time to the public history |

```sh
bun install --frozen-lockfile
bunx vitest run src/test/perc-past.test.ts src/test/perc-sizes.test.ts src/test/perc-chart-motion.test.ts src/test/perc-live-chart.test.ts
```

The tests use candle files that they make themselves. They check how files are read and joined, not whether a recorded price was
right.
