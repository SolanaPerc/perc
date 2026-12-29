# Shared vault: private-chain test

28 December 2026. The vault program tested here (`37e2…SmTp`) is on mainnet since that day and unused: no vault has been opened with it. The vault that is open since 29 Dec 2026 runs on the author's patched program (`56zn…51h7`); see `docs/perc-deployment.json`.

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

## The patched version, 28 December 2026

PERC's review named two things that keep the deployed vault closed. This is what was done about each, and what was
not.

**The withdrawal flaws are fixed in the author's own later version, and that version works with PERC's engine.**
The last revision of the vault before its port began is `5dc01fcbe5c19e0016ae529cfa8b33c9ddaf4706` (22 December).
It carries the three fixes named above. PERC compiled it unchanged with the toolkit that revision pins:

```
18aaa6b5efe8f7898950f5e7e006977842bf1ed4549540017b70e8952fe4af86  percolator_vault.so  74192 bytes
```

That is the fingerprint the upstream repository pins for the vault at that revision. Its vault account is 320
bytes; it refuses the 304-byte account of the deployed version.

The same rehearsal, on a private copy of Solana with the three unchanged mainnet engine programs
(`PERC_VAULT_PATCHED=1`, result in `rehearse-vault-patched-result.json`): 121 of 121 checks passed. Runs A and B are
the runs above. Run C is new and is the fixed bug itself:

- Three depositors (600, 300, 100), a trader long against the vault.
- Pausing the pool with nothing waiting is refused; so is pausing while free capital covers what waits.
- All three ask to withdraw; now a stranger can pause the pool, and the vault records the shares waiting.
- **The large request cannot be taken back while the others still wait** (refused). Before the fix this was the
  attack: ask for a large withdrawal and for one share, pause the pool, take the large request back, and the one
  share holds the pool shut for a whole waiting period.
- Reopening while those withdrawals wait is refused; a top-up onto a waiting receipt is refused.
- The trader closes against the paused pool. After the wait a stranger pays out all three, to the depositors.
- Nothing recorded at the pause is left, and anyone reopens the pool.

One earlier attempt of run A failed at the trader's first order (the engine's "not enough margin") straight after
the chain started; run alone and in the full run that is recorded, it passed. The same run A passes on the deployed
version. It is recorded here because it happened.

**What this does not fix.**

- **The deployed program is unchanged and cannot be changed.** `37e2…SmTp` has no upgrade key. The patched version
  is a new program at a new address: `56znbX2QbED7GoPYDRjw7Y8RGPnBGoVTEzYtCKjZ51h7`, deployed 28 Dec 2026 at the owner's word (74,192 bytes,
  SHA-256 `18aaa6b5efe8f7898950f5e7e006977842bf1ed4549540017b70e8952fe4af86`, read back equal, deploy transaction `5jxQjfwcpXsk1Eo1Lscg22zUSktkedWgZhFKv3QS3A2Bwvdm3baXgerAoLKMCctbXb7XfWHypGVfJJtvpFrZAHHT`), replaceable by PERC's deploy wallet. One vault
  is open with it since 29 Dec 2026 (`9euC1pbQ4iHmyv3KYqfvDQ2Loj93HAsToPbxZgSQKcrK`, a SOL market at 10x, deposits capped at
  10 USDC, withdrawals at once, the project's own 2 USDC). A test wallet deposited 1 USDC, traded once against the
  vault's pool and withdrew its share in full; receipts in `scripts/perc-mainnet/vault-receipts.json`. The site has no
  deposit screen.
- **The author left one gap open in the patched version himself:** a large request asked for one waiting period
  early can be paid in full and put back in during the pause, leaving a small one recorded (his `AUDIT.md`, gap 7).
  It can keep a pool shut for a waiting period; it does not take anybody's money. And he withdrew the vault from
  his repository the next day, "until after the port".
- **The stale-price defect is in the engine, not the vault.** No vault version fixes it. What PERC added is a
  website rule (`percVaultMarketProblem`): a shared vault only takes a market whose price is at least ten times
  above the engine's stale-price band. It binds what this site builds, not the program, and it does not help a
  market that falls further than that. The real fix is a new engine deployment
  (`perc-stale-price-migration.md`).
- Still not exercised: the vault's own liquidation takeover, the lockup, the deposit limit, more than one market
  per vault, PERC as the margin coin, long waits. Still no outside review.

At the time of that run the vault stayed closed. Since then the patched version was deployed and one capped vault
opened (see "Patched deployment" below); the instructions listed above are still not exercised.

## Deployment

The owner was told the above and chose to deploy the 18 December version. Deployed 28 December 2026:

- Program `37e2nhoxrzRPFysHd7F3kTva1k1BHu9u1GUQeUHDSmTp`, transaction `26YNzETMveEyFEzpqHe8W1axr4fX9cA3ssmHeJ9MyK1kvPadBgX1pzNKLZsPm5fUVhcFPeMGGphPexYbiefBgReF`, slot 486903305.
- Read back from Solana: 69,120 bytes, SHA-256 `abffc019…870ec4e2`, the compiled file byte for byte. Upgrade authority: none, so it can never be changed or fixed.
- Cost 0.179221832 SOL from the project's deploy wallet.

No vault has been opened with this first program, the site has no deposit screen for it, and no market's pool is owned by it. (The site's /shared-vault screen uses the patched program.)
Anyone could open a vault with this program themselves; that would be theirs, not PERC's.

## Patched deployment

Deployed 28 December 2026 with the owner's word: program `56znbX2QbED7GoPYDRjw7Y8RGPnBGoVTEzYtCKjZ51h7`, 74,192
bytes, SHA-256 `18aaa6b5…2fe4af86`, read back equal to the build of upstream revision `5dc01fcb`. Unlike the
first program it has an upgrade authority, PERC's deploy wallet, so it can be replaced.

On 29 December 2026 one vault was opened with it (`9euC1pbQ4iHmyv3KYqfvDQ2Loj93HAsToPbxZgSQKcrK`) behind a SOL 10x
market, with a 10 USDC deposit cap and 2 USDC of the project's own money; a test wallet deposited, traded and
withdrew. Every transaction is in `scripts/perc-mainnet/vault-receipts.json`. The site takes wallet-signed deposits
and withdrawals for this vault. It is unreviewed, and the engine's stale-price defect is not fixed by it.
