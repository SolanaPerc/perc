# Trust assumptions

What you rely on when you use a PERC market, and what has been measured. Each line says where the claim comes from.

## Checked by anyone, without keys

| Claim | How to check |
| --- | --- |
| Every program in [deployments](deployments.md) has the published code | `sh scripts/verify-programs.sh`, or the [Proofs page](https://solanapercolator.com/proofs), which hashes the engine code in your browser |
| Nobody can replace the three engine programs, the first vault or the coin price accounts | Same script: those code accounts have no upgrade authority |
| The patched vault and metric feeds **can** be replaced, by `7N3v…qiZB` | Same script prints the authority it read |
| Governance and Farms are closed: no code is left at their addresses | Same script |
| The same bytes run on Solana devnet, where the engine was deployed first | `solana program dump -ud <devnet address>`; addresses are in `src/lib/perc-verify.ts` |
| A market's fee recipient, launcher and price source | Read the market account with `percReadMarket` and `percPoolProblem` in `src/lib/perp-trade.ts` |

## Not proved

- **Source to bytes.** PERC rebuilt upstream revision `a0f07682` (15–18 Dec 2026) to the three mainnet fingerprints, byte for byte, on 28 Dec 2026; `scripts/rebuild-engine.sh` repeats it. That was one machine run by PERC. Until someone outside repeats it, you are trusting PERC's report or your own run.
- **Safety.** The engine has had no independent security review. The upstream authors describe it as research software.
- **Endorsement.** PERC is independent of the engine's author.

## Parties and keys

The full list of roles, with the upgrade authority and the price posters, is in the [threat model](threat-model.md).

| Party | What it can do | What it cannot do |
| --- | --- | --- |
| Market launcher | Owns the pool and can withdraw it. Measured on a private chain with the mainnet programs: a whole pool was withdrawn while no position was open against it. Receives the trade fees of a Dev market. | Change the market's leverage, fee, price source or fee recipient after launch. |
| Liquidation runner `Df8ZJ7PTKmrTwxLsDurw2osqZLzZbNUMgqjaFyoqVLrQ` (key held by the hosted site) | Take over or liquidate an account the engine judges under its margin. | Liquidate a healthy account (the engine refuses, error 116) or withdraw anybody's deposit. |
| Burn wallet `AiuArpbT8trMWLguuK6oY2MdrGYFZRgHqRNmeCFTKiv9` (key held by the hosted site) | Claim the fees of markets launched with the burn destination. The hosted runner swaps them for PERC and burns it. | Nothing on chain forces the swap and burn; that part is the site's conduct, with public receipts. It cannot touch pools or deposits. |
| Pyth | Publishes the price each feed-priced market follows. Coin and metric markets instead follow accounts written by a site-held key. | A market pauses orders while its feed is older than two minutes. |
| USDC issuer | Can freeze token accounts. | |

## Measured leverage

`programs/pumpfolio-perps/trading/rehearse-leverage.ts` in the site's source runs against a private chain with the mainnet program bytes, a 100 USDC pool and a 0.1% trade fee. It is not in this repository because it depends on the private-chain setup. Results of 27 Dec 2026:

| Market maximum | Most a trader could open | Cost to open and close, of the margin |
| --- | --- | --- |
| 10x | 9.7x | 3.4% |
| 20x | 18.9x | 6.6% |
| 100x | 78.5x | 27.3% |
| 500x | no order filled (matcher error 604) | |

Fees and the pool's spread come out of the margin before the position opens. 500x is no longer offered. Only 10x has been traded and liquidated with real money.

## Not implemented

Resting limit orders, scheduled funding payments, and any on-chain lock on the burn.
