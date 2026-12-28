# The stale-price defect: what protects markets now, and how PERC moves off it

Checked 28 December 2026. This file is the standing record of one defect in the programs PERC runs on Solana mainnet,
what the site does about it, what the site's rule does not do, and the plan for getting off it.

## The defect

Upstream issue [`aeyakovenko/percolator-lean#405`](https://github.com/aeyakovenko/percolator-lean/issues/405), fixed
upstream by `ce7c2e34` on 24 December 2026 — after the revision PERC deployed (`a0f07682`, 18 December 2026).

One price update may move a market's price by at most `floor(price x step / 10000)` units of a millionth of a dollar,
with the step halved one slot after the previous update. When that rounds to zero, the update still succeeds, the
price does not move, and the price's age is reset. In a market with open positions that means gains are not paid,
losing positions are not liquidated, and the stale-price wind-down is refused — while the market looks healthy.

With `step = liquidation margin / 10`:

- at or below `10000 / step` units the price can never move;
- at or below `20000 / step` units one update per slot can hold it still.

At 10x that is below $0.0002 and below $0.0004. At 100x, below $0.002 and below $0.005.

Reproduced on a private copy of Solana running the unchanged mainnet programs:
`programs/pumpfolio-perps/trading/rehearse-stale-price.ts`, result in
`programs/pumpfolio-perps/trading/rehearse-stale-price-result.json`.

## Why it cannot be fixed where it is

None of the five programs PERC deployed has an upgrade authority. The bytes at those addresses cannot be changed,
replaced or patched. The only way to a fixed engine is a new deployment at new addresses.

## What protects markets now — and what it does not

**Application-enforced.** `percStalePriceProblem` in `src/lib/perp-launch.ts` refuses a launch whose starting price
falls inside either band. Every launch path on the site builds its transaction through `percCreateMarket` in
`src/lib/perp-launch-tx.ts`, which calls it before any instruction is built, and the launch form shows the rule
before the wallet is asked to approve anything. The rule is tested in `src/test/perp-launch-guard.test.ts`.

The launch form also shows, before approval, how many times the feed price sits above the band at the chosen
leverage, lists the band check among its checks, and states in words that the check cannot change the engine
(`PERC_BAND_LIMITS` in `src/lib/perc-launch-plan.ts`). The Engineering page lists the defect with its upstream issue,
the reproduction, the last reading of live markets and what the website's rule does not do.

**This is a website rule, not a lock on Solana.** It binds what this site builds. It does not bind:

- anyone who builds the same instruction themselves and sends it to the core program;
- a market that was launched above a band and whose price later falls into one;
- any other interface to the same programs.

The deployed programs still carry the defect. Nothing here should be read as saying they have been fixed.

## Ongoing market monitoring

`scripts/perc-stale-price/monitor.ts` reads every market account of the core program on mainnet, parses each one with
the engine's own client, and compares its price with its own band. It sends nothing and holds no keys.

```sh
bun scripts/perc-stale-price/monitor.ts            # mainnet
bun scripts/perc-stale-price/monitor.ts <rpc-url>  # another read endpoint
```

It exits non-zero when any market is inside a band, so a scheduled run that fails is the alarm. Its output is
written to `docs/perc-stale-price-monitor.json`.

Last run, 28 December 2026: two markets, both SOL at 10x, prices about 148,000 times above the upper band, neither
affected.

What monitoring does not do: it cannot stop a market falling into a band, and it cannot close one that has. It only
says so, quickly.

## Migration strategy

The end state is PERC's markets running on an engine build that contains the upstream fix. Getting there is a
deployment, and a deployment needs the owner's explicit approval and funds. Nothing below has been done.

1. **Build the fixed revision.** Take an upstream revision at or after `ce7c2e34` and rebuild it with
   `scripts/rebuild-engine.sh`, changing the pinned revision. The recipe already fetches every dependency at a fixed
   commit, so the build is reproducible.
2. **Check the new fingerprints** against the build output, and record them the way `docs/perc-build-provenance.md`
   records the current ones.
3. **Rehearse on a private chain** with the new bytes, including the stale-price case that currently fails: the same
   market at 150 units with the feed 30% higher must now move.
4. **Deploy to new mainnet addresses** with no upgrade authority, from the PERC deploy wallet. This spends the
   owner's SOL and needs his word.
5. **Point new launches at the new engine** through the one network switch in `src/lib/perp-network.ts`, and keep
   `perc_markets.network` separating the two.
6. **Wind the old markets down**: stop offering new orders on them, close open positions, let the pool owners withdraw,
   and keep the old programs listed as historical until every position is flat.
7. **Never describe the old programs as fixed.** They keep the defect for as long as they exist.

What is decided: the order above, and that the old programs are never patched in place.
What waits on the owner: the choice of upstream revision, the deployment, the funds, and the moment trading moves.

## What is still unknown

- Whether any of the roughly 40 unread upstream commits from 18 to 23 December 2026 changes anything else in the
  deployed area. `docs/perc-upstream.md` lists them.
- How long a market would take to fall from its current price into a band. The monitor measures the distance now, not
  the rate.
