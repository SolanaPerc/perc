# SOL's market

SOL's new market is live. Since 2 January 2027 it is open to everybody at
[solanapercolator.com/sol-beta](https://solanapercolator.com/sol-beta).

You go long or short on SOL with USDC, from your own wallet. Your trading account is an account on Solana that belongs to
your wallet, and only your wallet can take money out of it. PERC's own pool, with PERC's own money, is on the other side
of every order.

Nobody can change the four programs under this market any more, PERC included. Everything on this page can be checked
without trusting us: see [Check it yourself](#check-it-yourself).

## The numbers

| | |
| --- | --- |
| Highest leverage | 3x |
| One order | 5 to 20 USDC |
| One wallet | up to 10 USDC |
| All traders together | 60 USDC. After that a wallet can still bring up to 5 USDC, until all together have 120 |
| Opening fee | 0.05% of the order |
| Closing fee | none |
| Spread | about 1% on every order, also one that closes |
| Opening and closing together | about 2.05% of the position |
| Liquidation at 3x | when the price falls about 15.8% (long) or rises about 10.4% (short). Less leverage gives more room |
| Between longs and shorts | they can pay each other up to 0.1% in about 4 hours |
| Cost of a liquidation | 0.5% of what is liquidated |

The fee, the margin rules and the cost of a liquidation are written into the market on Solana and cannot be changed. The
spread is a setting of PERC's pool. The leverage, order and deposit limits are rules of this website: somebody who writes
his own transactions is bound by the programs only.

The same numbers stand in [`src/lib/perc-beta-markets.ts`](../src/lib/perc-beta-markets.ts), which the site runs. Before
anything is opened, the site compares the market on Solana with them, through two separate connections, and opens nothing
if one number differs.

## What to know before you use it

- **This is a beta with real money. There has been no outside audit.** Put in only what you can lose.
- **What cannot be changed cannot be repaired either.** If there is a mistake in one of these programs, it stays there.
- The limits are small on purpose. They are there because this is a beta.
- When PERC's pool runs out of money, you cannot close until it is back or the market ends. In a fast crash winners may not
  be paid in full.
- The price comes from one trading pool on Solana. PERC watches how much money is in it. When it gets too little, opening
  and depositing stop, and you close through PERC's guard. Whoever pushes that one pool's price for some minutes can
  liquidate a position that would have held at the true price.
- If there is no new price for about 32 minutes, anybody can end the market for good. Positions then close at the last price.
- The engine is the work of Anatoly Yakovenko, used unchanged. He has not reviewed or endorsed PERC.

The market's own page says all of this too, before the deposit.

## The addresses

Four programs. The engine, the price link and the pool are shared: PERC's coming markets will run on the same three.

| Program | Address | Bytes | SHA-256 | Who can change it |
| --- | --- | --- | --- | --- |
| Engine | [`G2SfqTdnJdBi5GGP1izhtvcbdX1fJ9Qjyx4xtRpqC1CJ`](https://solscan.io/account/G2SfqTdnJdBi5GGP1izhtvcbdX1fJ9Qjyx4xtRpqC1CJ) | 260,296 | `162f869f5a92e4390f02430f44f82d62a53ebd0dd1cb68b3efef909b45636591` | nobody |
| Price link | [`9WL8yxfLsh3cNyXn2vA13E9dg63r2p6W2WnhwwT8AYVc`](https://solscan.io/account/9WL8yxfLsh3cNyXn2vA13E9dg63r2p6W2WnhwwT8AYVc) | 64,976 | `3d9febbb2cc9b8ba5ae161df5826618acc0d233a4b49fe23670e24e5ff2af8b8` | nobody |
| Pool | [`8zEU38qiGHANWNuZ97K8Aqpj49hsiSEU1nB2JNtwzbsw`](https://solscan.io/account/8zEU38qiGHANWNuZ97K8Aqpj49hsiSEU1nB2JNtwzbsw) | 19,584 | `14b7c4ad7c496d0c9cfcadc3e1867f7834c814d29ee15f79153c246630a3ffe3` | nobody |
| Price program | [`B3XEskzFTtck5w8VcWQpp32VnVRQWr671PK6pDnREFdq`](https://solscan.io/account/B3XEskzFTtck5w8VcWQpp32VnVRQWr671PK6pDnREFdq) | 29,288 | `8b0e1a504b70a417e2b65fb4fd0ec1a8cda60ca0f4b363d8323309cd77a64015` | nobody |

| Account | Address |
| --- | --- |
| Market | [`8hgxsPoGcbpuiVU9pi9tJL9PQ3hBjLuBUDMGYu1yKNxj`](https://solscan.io/account/8hgxsPoGcbpuiVU9pi9tJL9PQ3hBjLuBUDMGYu1yKNxj) |
| Exchange that holds the money of this one market | `AEwMkxbrXQTDDZtFiS4Ei8sjb8xJPUVKn8EcMPQeZpvh` |
| Link between the market and its price | `HUgRPLPBEwKRBdDDLjkWe59Hu3jfTiHBZMJmLheDR1Vh` |
| Price feed | `5sTLRdy7q7kzc3JxsGM92vb6xjcP7QR7dtLDJZ2D8x2r` |
| PERC's pool: its trading account | `21Y7iULbUzmco19eS4ndciidQF4u2EaX422dNyEug91G` |
| PERC's pool: its rules | `D7sm43jKFbHNNYbFBUQQP2uaWoMfyDvQpoK9SimEai6V` |

For programs: [`docs/sol-market.json`](sol-market.json).

## Check it yourself

None of this needs a key, a wallet or a fee. The first two need `curl` and `jq`, and the first one `base64`, `od` and
`sha256sum` too.

**1. All four programs at once.** Reads each one from Solana, hashes it, and compares hash, length and upgrade authority
with the table above:

```sh
PERC_MANIFEST=docs/sol-market.json sh scripts/verify-programs.sh
```

It ends with `All 4 programs match` and `4 cannot be changed`.

**2. That nobody can change a program.** Asks Solana for the account that holds the program's code. `authority` is the key
that may replace it; `null` means that there is none:

```sh
ask() { curl -s https://api.mainnet-beta.solana.com -H 'content-type: application/json' -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getAccountInfo\",\"params\":[\"$1\",{\"encoding\":\"jsonParsed\"}]}"; }
code=$(ask G2SfqTdnJdBi5GGP1izhtvcbdX1fJ9Qjyx4xtRpqC1CJ | jq -r .result.value.data.parsed.info.programData)
ask "$code" | jq .result.value.data.parsed.info.authority
```

Put any of the four addresses in the second line.

**3. The fingerprint, with Solana's own tool:**

```sh
solana program dump -u https://api.mainnet-beta.solana.com G2SfqTdnJdBi5GGP1izhtvcbdX1fJ9Qjyx4xtRpqC1CJ engine.so
sha256sum engine.so
```

**4. That the program on Solana is the published source.** Downloads the public source at the fixed commits, compiles the
four programs and compares them with the same fingerprints:

```sh
bash programs/sol-market/build.sh
```

The sources, the build steps and how long it takes: [`programs/sol-market`](../programs/sol-market/README.md).

## What we ran

On 2 January 2027 PERC ran all four checks on this page against Solana's public address:

- All four programs have the lengths and fingerprints in the table. None of them has an upgrade authority.
- All four were built again from the public source at the fixed commits, in an empty folder on one Linux machine. Every file
  came out byte for byte as the one on Solana.

Nobody outside PERC has told us yet that they repeated this. A matching fingerprint shows which source a program was made
from; it does not show that the source has no mistakes.
