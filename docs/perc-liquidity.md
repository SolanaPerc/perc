# PERC liquidity

The Earn page at `/earn` lists verified perpetual-market pools, not token swap pools or shared deposit vaults. Each pool belongs to the wallet that launched its market. There are no public LP shares. A different wallet's deposit is trading collateral, not liquidity in the launcher's pool.

## Provide liquidity

Launch a market, choose USDC or PERC and a pool size. The launcher funds the pool plus a 10% bad-debt buffer and 10% insurance, before network and account costs. The smallest choices are 100 USDC (120 USDC total) and 10,000 PERC (12,000 PERC total).

To top up an existing pool, open the market, connect its launcher wallet and use **Your account → Deposit** in its fixed margin currency. The owner's engine account is the pool account. Transactions are rehearsed before wallet approval.

## Withdraw liquidity

With the launcher wallet connected, open the market and check **Deposited, free**. Enter an amount and use **Withdraw**. The engine settles outstanding exposure and checks remaining margin. Open positions and losses may reduce the available amount. Buffer and insurance are separate from this withdrawal. Removing pool liquidity does not close the market.

## Returns and risks

Earn shows chain-read pool balances in their own currency, including locked margin. These are not freely withdrawable balances. It does not calculate APY: no verified pool-return history is available. Trade fees go to the recipient fixed at launch (launcher or PERC burn wallet); they are not automatically pool earnings. No scheduled funding payments are enabled.

Pools take the other side of traders' orders. Inventory, trader profits, bad debt and liquidation can cause losses. PERC price risk, USDC issuer and peg risk, stale or manipulable price sources, program defects and network failures also apply. The deployed engine has no outside review. All deposited funds can be lost.

The page links to existing launcher-wallet controls. No shared vault, spending permission or new transaction builder is introduced.

## Holder access requests

Holders can use **Request liquidity access** on Earn to leave a self-reported wallet, email or X handle, preferred market, currency, intended amount and optional message. Risk acknowledgement is required. No wallet signature or payment is requested; holdings and wallet ownership are not verified.

Requests are saved privately in `perc_liquidity_requests`, starting with `status = new`. The owner can use `status` (`new`, `contacted`, `closed`) and `follow_up_notes` to track follow-up in the Cloud table. Visitors cannot read, update or delete requests. An identical retry uses the same request ID and does not insert twice.

The server attempts one owner email after saving, using the request ID as its notification idempotency key. A failed email never discards a saved request. Requests do not grant liquidity access, change launcher-only pool ownership or move funds.

## Access timing and withdrawal limits

There is no promised access-review time, published queue position or automatic acceptance. Requests take no deposit, so they have no withdrawal queue. Existing pool owners can withdraw only free collateral accepted by the engine's settlement and margin checks; locked exposure, losses and stale prices can limit withdrawals. No future public-share or shared-vault withdrawal timetable is offered.

The [Transparency dashboard](https://solanapercolator.com/analytics) shows pool capital, locked margin and counterparty inventory. These are readings, not a promise that an amount can be withdrawn.