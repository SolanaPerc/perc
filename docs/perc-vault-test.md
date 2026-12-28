# Shared vault: private-chain test

28 December 2026. The vault program is on mainnet since that day; no vault has been opened with it and no deposits are taken.

## What was tested

The engine's author wrote a vault program for this engine, `Percolator.PercolatorVault` in
[percolator-lean](https://github.com/aeyakovenko/percolator-lean). PERC compiled it from revision
`a0f07682dd3add187260e7fa8e16fa7c1adcffb2`, the same revision that rebuilds to PERC's mainnet engine
(`perc-build-provenance.md`), with the toolkit's `--certify` option:

```
abffc0196a2bdc86a626a7eb5907c8e02cafad9fe3747482a328303d870ec4e2  percolator_vault.so  69120 bytes
```

That is the fingerprint the upstream repository pins for this program at that revision.

The vault owns a market's pool account through an address only the program can sign for. Its terms and its pool
rules are fixed once; there is no admin key. Depositors hold receipts for shares; the first deposit locks 1,000
shares for good.

## The run

`programs/pumpfolio-perps/trading/rehearse-vault.ts`, on a private copy of Solana holding the three unchanged
mainnet engine programs, the real SOL price account and stand-in USDC. Transactions are built by
`src/lib/perc-vault-tx.ts`. Result: 79 of 79 checks passed (`rehearse-vault-result.json`).

Run A, withdrawals wait 20 slots, market launched 2.4% above the feed:

- A market launched the ordinary PERC way, its pool owned by the vault. Binding the rules a second time is refused.
- A first deposit under the minimum is refused. Deposits of 600 and 300; shares match the rule; 1,000 locked.
- A stranger using another depositor's receipt is refused.
- A trader opens 0.5 SOL long at 20x against the vault. A deposit while the market price is off the feed is refused.
- The trader falls under the margin; PERC's liquidation runner closes the position against the vault. The vault is
  worth more than was deposited.
- A third deposit of 100 at the higher value gets fewer shares than coins.
- Withdrawing without asking, asking twice and withdrawing before the wait are each refused. After the wait the
  first depositor is paid exactly their share (600.504862 for 600); a stranger pays out the second depositor's
  matured withdrawal to the depositor, not to themselves (300.252931 for 300); the third gets their deposit back to
  within one unit and none of the earlier gain.

Run B, withdrawals at once:

- Deposits of 600 and 300, a trader long 0.5 SOL at 10x.
- The feed price rises 3% (see below). A deposit while the market price is catching up is refused.
- With capital backing the position, the vault is worth less. One depositor withdraws half, paid at the lower
  value; a third deposits 100 and gets more shares than coins.
- The trader closes in profit (60 to 60.77). Everyone withdraws: the two who were in before the loss carry it in
  proportion (-0.554 and -0.281), the one who came after carries none.

In both runs every receipt ends closed, only the locked shares remain, about 0.001 coin is left, and the vault's
own token account holds nothing.

To move the price, the private chain loads a test-only program (`trading/feed-setter`) at the price program's
address, so the copied price account can be rewritten. It has no checks and exists only for this test.

## What this does not establish

- **The version is superseded.** After 18 December the author fixed vault bugs (22 December: a cancel shrinking
  the saved payout cap, binding two instructions to the configured pool rules, a dust request blocking the pool
  from reopening) and on 23 December removed the vault and its pool program from the repository "until after the
  port". The tested bytes do not have those fixes. PERC's mainnet engine cannot be upgraded, so a later vault may
  not fit it.
- **Not everything was exercised:** the vault's own liquidation takeover, the lockup, the deposit limit, the
  pool-exit instructions, more than one market per vault, PERC as the margin coin, and long waits.
- **Proof gaps stated upstream:** the compiled share ledger is not shown to refine its model, and several queue
  handlers have no backward specification.
- **No outside review**, of the vault or of this test.
- **Fair Launch:** no escrow program is written.

## Deployment

The owner was told the above and chose to deploy the 18 December version. Deployed 28 December 2026:

- Program `37e2nhoxrzRPFysHd7F3kTva1k1BHu9u1GUQeUHDSmTp`, transaction `26YNzETMveEyFEzpqHe8W1axr4fX9cA3ssmHeJ9MyK1kvPadBgX1pzNKLZsPm5fUVhcFPeMGGphPexYbiefBgReF`, slot 486903305.
- Read back from Solana: 69,120 bytes, SHA-256 `abffc019…870ec4e2`, the compiled file byte for byte. Upgrade authority: none, so it can never be changed or fixed.
- Cost 0.179221832 SOL from the project's deploy wallet.

No vault has been opened with it, the site has no deposit screen for it, and no market's pool is owned by it.
Anyone could open a vault with this program themselves; that would be theirs, not PERC's.
