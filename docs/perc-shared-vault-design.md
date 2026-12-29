# Shared liquidity vault: design for review

This began as a design only. Status on 29 December 2026: one small vault is open on Solana mainnet behind one SOL market, with a ten USDC deposit limit, running the engine author's vault program in a patched revision that has had no outside review and that PERC's deploy wallet can replace (`docs/perc-vault-test.md`, `docs/perc-deployment.json`). Every other pool is still owned and funded by the wallet that launched its market. No return is offered anywhere. The sections below are the original design and are kept as written; where they say an outside review comes first, that did not happen: the owner chose to deploy without one.

## Goal

Let several wallets fund one market's pool and leave with their share of what the pool is worth, without the site holding their money and without one depositor being able to take another's.

## Why it cannot be done in the interface alone

The engine has one pool account per market, owned by one wallet. Sharing it needs a program that owns that account and keeps the share ledger. That is a new financial program on mainnet, so it needs an outside review and the owner's explicit approval before any deployment.

## Parts

- **Vault program.** Owns the pool's engine account through an address only the program can sign for. No admin key can withdraw.
- **Shares.** A share token per vault. Shares are minted on deposit and burned on withdrawal at the vault's value per share.
- **Value per share.** Pool capital plus locked margin plus the pool's unrealised result at the engine's own price, divided by shares outstanding, always in the market's margin coin. USDC and PERC vaults never mix.
- **Deposits.** Priced at the value per share read in the same transaction, rounded against the depositor. Refused while the market's price feed is stale, so nobody buys in at an old price.
- **Withdrawals.** A request, then a claim after a waiting period. A claim pays at the lower of the value at request and at claim, and only from capital the engine reports as free. If free capital is short, claims are paid in request order as it frees up. This is the queue; its length and the waiting period must be shown before anyone deposits.
- **Losses.** Traders' profits are the pool's losses. They lower the value per share for everyone equally. There is no protected class and no promised floor.
- **Fees.** Trade fees go where the market's launch fixed them. A vault earns them only for markets whose fee destination is the vault; otherwise the vault's result is trading result alone, and the page must say so.
- **First deposit.** A minimum first deposit with a small amount of shares locked for good, so the first depositor cannot inflate the share price to round later depositors to zero.

## What must be proved or tested before review

1. Shares in and out conserve value: no sequence of deposits and withdrawals leaves a wallet with more than its share, including with rounding.
2. A deposit or withdrawal around a price update cannot extract value from the others (stale-price refusal, request-then-claim).
3. The queue cannot be starved or jumped, and a tiny request cannot block a large one.
4. The vault can never sign anything but deposits to and withdrawals from its own engine account.
5. A full run on a private chain with the mainnet engine builds: deposit by three wallets, trader wins, trader loses, liquidation, queued withdrawal with capital locked, last withdrawal empties the vault.

## What the pages may say, and when

| State | Earn says |
| --- | --- |
| Before the first vault | Pools are launcher-owned. Request contact. No yield figure. |
| Now (one vault open, unreviewed) | Each pool is marked launcher-funded or shared vault from its owner on Solana. Deposits into the vault are linked, with its limit, its withdrawal condition and the missing review stated. No yield figure. |
| Program written and tested on a private chain | The same, plus that a shared vault is in testing. |
| Outside review done and owner approves deployment | Deposits open, with the waiting period, the queue length and the measured result since launch. Never a projected APY. |

## Open questions for the owner

- Waiting period for withdrawals.
- Whether a vault may be created by anyone or only for listed markets.
- Whether fee destination "vault" becomes a launch choice.
