# Proof coverage

Written from `src/lib/perc-proof-center.ts` by `bun scripts/perc-proofs/matrix.ts`; a test fails when this file is not current. The same list is on the site at `/proofs`.

Five labels. They are never added together and there is no score.

- **Machine-checked theorem** (54). A statement the Lean 4 compiler checked about a written model, under the assumptions listed with it. The model was written by reading a program's source and is compared with that program by tests. It is not a statement about the compiled bytes.
- **Model only** (4). A machine-checked theorem about rules that no deployed program was built from or compared with. It says what such rules would guarantee, and nothing about anything on Solana.
- **Tested implementation** (5). The real implementation was run on listed inputs and agreed with the model or with a second implementation. Agreement on those inputs, not a proof for all inputs.
- **Reproduced binary** (2). A program file whose SHA-256 equals the bytes read back from its address on Solana, with the source and toolchain that build it. Says which bytes run, not that they are correct.
- **Unverified assumption** (7). Something the guarantees rely on that nobody has verified. Stated so it is not mistaken for a result.

The 54 machine-checked theorems are 43 primary statements and 11 supporting lemmas, all about the two price programs' models and the posting code. The 4 model-only results (shared-vault share arithmetic) are counted apart: the model they are about is not the deployed vault program.

A proof about a model says what the written rules imply. It does not show that outside data is true, that a posted number is right, or that a deployed program is safe.

No Lean theorem here is a statement about the compiled programs. The deployed Rust programs are **not formally verified**: a Lean model of each was written by reading its source, theorems were proved about the model, and the model was compared with the source and with the deployed program files on generated inputs.

## One command

```sh
sh scripts/verify-all.sh
```

It prints PASS, FAIL or NOT RUN with a reason for every step and exits 0 only when every step ran and passed (2 when a step could not run).

## Pins

| What | Pin |
| --- | --- |
| Lean | Lean 4.36.0 (commit 611c117bfaf7b7ae1cfcf246ce6fba31e8f509e9), no dependencies |
| Rust | rustc 1.99.1 for the host tests; solana-program 2.2 and litesvm 0.18.2 from the committed lockfiles |
| Program builds | Solana platform-tools v1.59 for the program builds |
| `programs/perc-metric/src/lib.rs` | SHA-256 `16bf9b9a3262d82264a5464925442d7182ca76bafbffaf93c38da230c2bf4c04` |
| `programs/perc-feed/src/lib.rs` | SHA-256 `e98aafbff6e142390b8e65cc237752e2b12411f5e1f5c33bbcf9725ac76595ef` |
| `src/lib/perc-metric.ts` | SHA-256 `4ddc3537abcc7d62fc97f16b770070e5021bd22f8e5419f5bee00ea4af82a01e` |
| `programs/perc-metric/build/perc_metric.so` | SHA-256 `e17bfcac88745fcc727c2ff7ef5d94abb2bf305270e3e513a6675d64cb330881` |
| `programs/perc-feed/build/perc_feed.so` | SHA-256 `1c8e2864e8392515a980c9983b3e0dc90878017aea2bd2ecb8b2fe112f843d6f` |
| `programs/perc-oracle/vectors/oracle.txt` | SHA-256 `ec811442313db5100e90a1e2d4a160d5f3a87567600d439779a47ad496065e31` |
| Number-feed program on Solana | `2eeNrUqBaZGMcLQDLDsW9iiNChxEB729XTV9nswtuj7z`, replaceable by PERC's deploy wallet |
| Coin-price program on Solana | `83RJbxVc5AViAdedES6B3njfScLHN9WJzHZeBQLYiYMh`, no upgrade key |

## Every guarantee

### Number feeds: one post

Applies to: perc-metric at 2eeNrUqBaZGMcLQDLDsW9iiNChxEB729XTV9nswtuj7z (77,560 bytes, SHA-256 e17bfcac8874…); source programs/perc-metric/src/lib.rs, SHA-256 16bf9b9a3262…. PERC's deploy wallet can replace this program: the statement is about these bytes' source only.

Check: `cd programs/perc-oracle && lake build --wfail && lake env lean scripts/AxiomAudit.lean`

| Label | Statement | Theorem | Production function | Assumes | Unproven |
| --- | --- | --- | --- | --- | --- |
| Machine-checked theorem | An accepted post writes a price above zero and at most 1,000,000 dollars, the same in both accounts, equal to value × unit without wrapping, with confidence one and the clock's slot. | `post_price_in_bounds` in `MetricProofs.lean` | `post` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem | No post is accepted unless the poster check passed. | `post_requires_poster` in `MetricProofs.lean` | `post` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. The check itself is "the first account signed and is the fixed poster address"; that a signer flag means a valid signature is the Solana runtime's rule. | That the poster key is used honestly, or that it has not been copied. The key is derived from a seed PERC's server holds. |
| Machine-checked theorem | A post from anyone else is refused before anything else is looked at. | `stranger_refused` in `MetricProofs.lean` | `post` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem | A post never changes a feed's name, definition hash, unit, step or wait. | `post_keeps_terms` in `MetricProofs.lean` | `post` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. That a feed's address fixes its terms rests on SHA-256 and Solana's derived addresses, which the model does not contain. |
| Machine-checked theorem | After the first post, a post that changes the price moves it by at most max(floor(last × step / 10000), 1) millionths of a dollar, up or down. This is the exact rule, integer rounding included. | `post_move_within_step` in `MetricProofs.lean` | `post, step` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. The feed is in a valid state (Valid), which every opened feed is and every accepted post keeps. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem | Whatever a feed's terms, a changed price is within a quarter of the last one, or one millionth of a dollar. | `post_move_within_quarter` in `MetricProofs.lean` | `post, step` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem | After the first post, a post that changes the price comes no sooner than the slot of the last move plus the feed's wait (a saturating sum). | `post_wait_respected` in `MetricProofs.lean` | `post` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem | The same without saturation: when last move + wait fits a 64-bit word, the post's slot is at least that. | `post_wait_exact` in `MetricProofs.lean` | `post` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem | Two posts that each move the price are at least the feed's wait apart. | `moves_are_spaced` in `MetricProofs.lean` | `post` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. The two posts are consecutive accepted posts and the sum fits a 64-bit word. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem | A post of the unchanged price leaves the price, the value and the slot of the last move as they were, and renews only the slot the engine reads. | `refresh_keeps_move_slot` in `MetricProofs.lean` | `post` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem | A refused post changes nothing. | `rejected_keeps_state` in `MetricProofs.lean` | `post` | In the model a refusal returns no state. On Solana this is the runtime discarding an aborted instruction's writes; the program relies on it for the one refusal that follows its first write (the post counter overflowing, which needs 2^64 posts). | Solana's atomicity itself. It is assumed, not modelled. |
| Machine-checked theorem | A post from anyone but the poster leaves the feed exactly as it was. | `stranger_changes_nothing` in `MetricProofs.lean` | `post` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem | From a valid state, an accepted post leaves a valid state: every stored word fits 64 bits and the record agrees with itself. | `post_keeps_valid` in `MetricProofs.lean` | `post` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. Inputs are 64-bit words and the clock has not gone back. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem | No intermediate value of an accepted post wraps: the price product fits 64 bits, the 128-bit product in step fits 128 bits, its quotient fits 64 bits, and so does the post counter. | `post_arithmetic_fits` in `MetricProofs.lean` | `post, step` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem | Any run of accepted posts from a valid state stays valid and keeps the feed's terms and name. | `run_keeps_valid` in `MetricProofs.lean` | `post` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. A clock that does not go back. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem | A newly opened feed is valid, carries exactly the terms it was opened with and has no price. | `open_valid` in `MetricProofs.lean` | `open` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. The address derivation and the account creation are not in the model. |
| Machine-checked theorem | Terms outside the limits (unit 0 or above the price cap, step 0 or above 25%, wait 0) open nothing, and an open feed cannot be opened again. | `open_refuses` in `MetricProofs.lean` | `open` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem | A price passes the step check exactly when it is within max(floor(last × step / 10000), 1) of the last price. | `step_accepts_iff` in `MetricProofs.lean` | `step` | last ≥ 1, both prices fit 64 bits, step ≤ 2500. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem | From a price of at least one, the subtraction in step cannot underflow. | `step_no_panic` in `MetricProofs.lean` | `step` | last ≥ 1, last fits 64 bits, step ≤ 2500. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem (supporting) | With a step of at most 25% the truncating cast in step truncates nothing. | `room_exact` in `MetricProofs.lean` | `step` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem (supporting) | The room of one post is at most a quarter of the last price, or one. | `room_le_quarter` in `MetricProofs.lean` | `step` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem (supporting) | Acceptance, condition by condition, in the order the source checks. | `accepted_iff` in `MetricProofs.lean` | `post` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem (supporting) | An accepted post writes exactly the next state. | `post_ok_iff` in `MetricProofs.lean` | `post` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem (supporting) | The product of two 64-bit words fits 128 bits, so the widened product in step cannot wrap. | `mul_fits_u128` in `Words.lean` | `step` | Natural-number arithmetic. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem (supporting) | A saturating sum fits 64 bits. | `satAdd_lt` in `Words.lean` | `post` | Natural-number arithmetic. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem (supporting) | Without overflow a saturating sum is the sum. | `satAdd_eq` in `Words.lean` | `post` | Natural-number arithmetic. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem (supporting) | A saturating sum is never more than the true sum. | `satAdd_le` in `Words.lean` | `post` | Natural-number arithmetic. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |

### Number feeds: the stated exceptions

Applies to: perc-metric at 2eeNrUqBaZGMcLQDLDsW9iiNChxEB729XTV9nswtuj7z (77,560 bytes, SHA-256 e17bfcac8874…); source programs/perc-metric/src/lib.rs, SHA-256 16bf9b9a3262…. PERC's deploy wallet can replace this program: the statement is about these bytes' source only.

Check: `cd programs/perc-oracle && lake build --wfail && lake env lean scripts/AxiomAudit.lean`

| Label | Statement | Theorem | Production function | Assumes | Unproven |
| --- | --- | --- | --- | --- | --- |
| Machine-checked theorem | Exception: on a feed with no post, the poster's post of any value whose price is above zero and at most the cap is accepted at any slot. The first number is bound by no step and no wait. | `first_post_is_free` in `MetricProofs.lean` | `post` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. | Nothing limits the first number but the price cap. For the three open feeds the first posts are already on Solana. |
| Machine-checked theorem | Exception: the poster can post the unchanged value again at any slot. A refresh is never refused for the wait or the step. | `refresh_always_accepted` in `MetricProofs.lean` | `post` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem | Exception: every accepted post, a refresh included, replaces the stored snapshot hash and adds one to the post counter. The program does not tie the stored hash to the post that moved the price. | `refresh_may_replace_evidence` in `MetricProofs.lean` | `post` | The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's. | That the stored hash is the hash of the reading the price moved on. PERC's posting code keeps the moving reading's hash on a refresh; the program does not require it. |

### Coin prices

Applies to: perc-feed at 83RJbxVc5AViAdedES6B3njfScLHN9WJzHZeBQLYiYMh (SHA-256 1c8e2864e839…, no upgrade key); source programs/perc-feed/src/lib.rs, SHA-256 e98aafbff6e1….

Check: `cd programs/perc-oracle && lake build --wfail && lake env lean scripts/AxiomAudit.lean`

| Label | Statement | Theorem | Production function | Assumes | Unproven |
| --- | --- | --- | --- | --- | --- |
| Machine-checked theorem | An accepted post writes a price above zero and at most 1,000,000 dollars, a confidence no larger than the price, and the clock's slot. | `feed_price_in_bounds` in `Feed.lean` | `post` | The model in Feed.lean: account and signer checks are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem | No post is accepted unless the poster check passed. | `feed_requires_poster` in `Feed.lean` | `post` | The model in Feed.lean: account and signer checks are booleans; the slot is the clock's. | That the poster key is used honestly. It is derived from a seed PERC's server holds. |
| Machine-checked theorem | A refused post changes nothing. | `feed_rejected_keeps_state` in `Feed.lean` | `post` | In the model a refusal returns no state; on Solana, the runtime's atomicity. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem | What this program does not limit: whatever the account holds, the poster's post of any price from one millionth to 1,000,000 dollars is accepted in one instruction. There is no step and no wait. | `feed_has_no_movement_limit` in `Feed.lean` | `post` | The model in Feed.lean: account and signer checks are booleans; the slot is the clock's. | Nothing bounds how far a coin price moves in one post. The key decides it. |
| Machine-checked theorem (supporting) | Acceptance, condition by condition. | `accepted_iff` in `Feed.lean` | `post` | The model in Feed.lean: account and signer checks are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |
| Machine-checked theorem (supporting) | An accepted post writes exactly its three words. | `post_ok_iff` in `Feed.lean` | `post` | The model in Feed.lean: account and signer checks are booleans; the slot is the clock's. | That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof. |

### The three numbers: arithmetic

Applies to: PERC's posting code, src/lib/perc-metric.ts (server side, not a Solana program).

Check: `cd programs/perc-oracle && lake build --wfail && lake env lean scripts/AxiomAudit.lean`

| Label | Statement | Theorem | Production function | Assumes | Unproven |
| --- | --- | --- | --- | --- | --- |
| Machine-checked theorem | The holder count never exceeds the number of accounts listed. | `holders_le_accounts` in `Formulas.lean` | `percHoldersValue` | The inputs a published snapshot lists, taken as given. | That the inputs are complete or true: they are PERC's saved records and one RPC provider's answer. That the TypeScript computes these definitions for every input: the two were compared on generated inputs. |
| Machine-checked theorem | An empty account adds no holder; a funded one adds exactly one. | `holders_cons` in `Formulas.lean` | `percHoldersValue` | The inputs a published snapshot lists, taken as given. | That the inputs are complete or true: they are PERC's saved records and one RPC provider's answer. That the TypeScript computes these definitions for every input: the two were compared on generated inputs. |
| Machine-checked theorem | The volume number is never below one hundred. | `volume_ge_floor` in `Formulas.lean` | `percVolumeValue` | The inputs a published snapshot lists, taken as given. | That the inputs are complete or true: they are PERC's saved records and one RPC provider's answer. That the TypeScript computes these definitions for every input: the two were compared on generated inputs. |
| Machine-checked theorem | With no counted fill the volume number is exactly one hundred. | `volume_empty` in `Formulas.lean` | `percVolumeValue` | The inputs a published snapshot lists, taken as given. | That the inputs are complete or true: they are PERC's saved records and one RPC provider's answer. That the TypeScript computes these definitions for every input: the two were compared on generated inputs. |
| Machine-checked theorem | One more fill never lowers the volume number. | `volume_mono` in `Formulas.lean` | `percVolumeValue` | The inputs a published snapshot lists, taken as given. | That the inputs are complete or true: they are PERC's saved records and one RPC provider's answer. That the TypeScript computes these definitions for every input: the two were compared on generated inputs. |
| Machine-checked theorem | The order in which a snapshot lists its fills does not change the number. | `volume_perm` in `Formulas.lean` | `percVolumeValue` | The inputs a published snapshot lists, taken as given. | That the inputs are complete or true: they are PERC's saved records and one RPC provider's answer. That the TypeScript computes these definitions for every input: the two were compared on generated inputs. |
| Machine-checked theorem | Rounding only lowers a fill: its counted size is at most quantity × price. | `micro_rounds_down` in `Formulas.lean` | `percVolumeValue` | The inputs a published snapshot lists, taken as given. | That the inputs are complete or true: they are PERC's saved records and one RPC provider's answer. That the TypeScript computes these definitions for every input: the two were compared on generated inputs. |
| Machine-checked theorem | A counted fill counts for floor(quantity × price / 1,000,000); the above-zero test in the code changes nothing. | `micro_eq` in `Formulas.lean` | `percVolumeValue` | The inputs a published snapshot lists, taken as given. | That the inputs are complete or true: they are PERC's saved records and one RPC provider's answer. That the TypeScript computes these definitions for every input: the two were compared on generated inputs. |
| Machine-checked theorem | The whole-dollar rounding is the floor on both sides of zero. | `dollars_is_floor` in `Formulas.lean` | `percProfitValue` | The inputs a published snapshot lists, taken as given. | That the inputs are complete or true: they are PERC's saved records and one RPC provider's answer. That the TypeScript computes these definitions for every input: the two were compared on generated inputs. |
| Machine-checked theorem | The trader-result number is never below one, so it is never refused for being zero. | `profit_ge_one` in `Formulas.lean` | `percProfitValue` | The inputs a published snapshot lists, taken as given. | That the inputs are complete or true: they are PERC's saved records and one RPC provider's answer. That the TypeScript computes these definitions for every input: the two were compared on generated inputs. |
| Machine-checked theorem | Above its floor the number is exactly 100,000 plus the floored dollars. | `profit_exact` in `Formulas.lean` | `percProfitValue` | The inputs a published snapshot lists, taken as given. | That the inputs are complete or true: they are PERC's saved records and one RPC provider's answer. That the TypeScript computes these definitions for every input: the two were compared on generated inputs. |
| Machine-checked theorem | Where the number stops following the result: once traders are down by 99,999 dollars or more it is pinned at one. | `profit_pinned` in `Formulas.lean` | `percProfitValue` | The inputs a published snapshot lists, taken as given. | Nothing makes the number meaningful below that point. |
| Machine-checked theorem (supporting) | A sum of amounts above zero is not negative. | `sumPos_nonneg` in `Formulas.lean` | `percProfitValue` | The inputs a published snapshot lists, taken as given. | That the inputs are complete or true: they are PERC's saved records and one RPC provider's answer. That the TypeScript computes these definitions for every input: the two were compared on generated inputs. |

### The site's choice of what to post

Applies to: PERC's posting code, src/lib/perc-metric.ts (server side, not a Solana program).

Check: `cd programs/perc-oracle && lake build --wfail && lake env lean scripts/AxiomAudit.lean`

| Label | Statement | Theorem | Production function | Assumes | Unproven |
| --- | --- | --- | --- | --- | --- |
| Machine-checked theorem | The value PERC's posting code picks is never refused by the program's rules: before the first post, while waiting (a refresh) and when stepping. | `client_post_accepted` in `Poster.lean` | `percMetricPostValue` | Valid feed state; unit ≥ 1; step ≤ 2500; prices at most the cap. | That the TypeScript computes these definitions for every input; the stepping function was compared on generated inputs, the wait-and-refresh choice was not. That the server runs this code. |
| Machine-checked theorem | The stepped value's price always passes the program's step check. | `nextValue_passes_step` in `Poster.lean` | `percMetricNextValue` | Valid feed state; unit ≥ 1; step ≤ 2500; prices at most the cap. | That the TypeScript computes these definitions for every input; the stepping function was compared on generated inputs, the wait-and-refresh choice was not. That the server runs this code. |
| Machine-checked theorem | The stepped value lies between the last value and the target and never overshoots. | `nextValue_bounds` in `Poster.lean` | `percMetricNextValue` | Valid feed state; unit ≥ 1; step ≤ 2500; prices at most the cap. | That the TypeScript computes these definitions for every input; the stepping function was compared on generated inputs, the wait-and-refresh choice was not. That the server runs this code. |
| Machine-checked theorem | When last value × step ≥ 10000 (one step is worth at least one whole unit) and the target differs, the stepped value differs from the last value: the number can move. | `nextValue_moves` in `Poster.lean` | `percMetricNextValue` | Valid feed state; unit ≥ 1; step ≤ 2500; prices at most the cap. | That the TypeScript computes these definitions for every input; the stepping function was compared on generated inputs, the wait-and-refresh choice was not. That the server runs this code. |
| Machine-checked theorem | Where a number is stuck: with a unit above one and a step worth less than one whole unit, the stepped value is the last value whatever the target. With the terms in use (2%, one cent a unit) that is every value below 50; with 10% a step, every value below 10. | `nextValue_stuck` in `Poster.lean` | `percMetricNextValue` | Valid feed state; unit ≥ 1; step ≤ 2500; prices at most the cap. | Nothing moves a feed out of that range with this code. The three numbers are far above it today (holders about 900, volume at least 100, trader result near 100,000). |

### Shared vault: share rules

Applies to: None. The vault open on Solana runs the engine author's program, which was not built from these rules and was not compared with them.

Check: `cd programs/perc-vault && lake build --wfail && lake env lean scripts/AxiomAudit.lean`

| Label | Statement | Theorem | Production function | Assumes | Unproven |
| --- | --- | --- | --- | --- | --- |
| Model only | Over any sequence of deposits and withdrawals, by anyone, in any order, the coins behind each share never fall. | `sequence_keeps_share_value` in `Sequence.lean` | none | Whole-unit arithmetic on a vault's coins and shares; nothing changes the vault's value from outside; a vault that already has shares. | Anything about the deployed vault program, trading results that change a vault's value, the withdrawal queue, or the first deposit. |
| Model only | A holder who burns shares after other people's deposits and withdrawals is paid at least as much as before them, up to rounding. | `waiting_costs_nothing` in `Sequence.lean` | none | Whole-unit arithmetic on a vault's coins and shares; nothing changes the vault's value from outside; a vault that already has shares. | Anything about the deployed vault program, trading results that change a vault's value, the withdrawal queue, or the first deposit. |
| Model only (supporting) | One deposit or withdrawal never lowers the coins behind each share. | `step_keeps_share_value` in `Sequence.lean` | none | Whole-unit arithmetic on a vault's coins and shares; nothing changes the vault's value from outside; a vault that already has shares. | Anything about the deployed vault program, trading results that change a vault's value, the withdrawal queue, or the first deposit. |
| Model only (supporting) | A vault without shares never gets any by these rules: the first deposit's rule is not specified. | `no_shares_stays` in `Sequence.lean` | none | Whole-unit arithmetic on a vault's coins and shares; nothing changes the vault's value from outside; a vault that already has shares. | Anything about the deployed vault program, trading results that change a vault's value, the withdrawal queue, or the first deposit. |

### Model against program

Applies to: perc-metric at 2eeNrUqBaZGMcLQDLDsW9iiNChxEB729XTV9nswtuj7z (77,560 bytes, SHA-256 e17bfcac8874…); source programs/perc-metric/src/lib.rs, SHA-256 16bf9b9a3262…. PERC's deploy wallet can replace this program: the statement is about these bytes' source only.

Check: `cd programs/perc-metric/runner && cargo test --test lean_model -- --nocapture`

| Label | Statement | Theorem | Production function | Assumes | Unproven |
| --- | --- | --- | --- | --- | --- |
| Tested implementation | The number-feed program file with the mainnet fingerprint gave the same outcome and the same stored words as the Lean model on 1,600 generated posts across 45 openings, run in a local Solana virtual machine. | — | `process (open, post)` | Signature checking was switched off in that machine, so the poster's account could be marked as signer without its key: the program's own check ran, ed25519 did not. Inputs come from a fixed-seed generator plus boundary cases. | Agreement on inputs that were not run. No statement about all inputs follows. |
| Tested implementation | The coin-price program file with the mainnet fingerprint agreed with the Lean model on 300 generated posts, and a refused post left the account unchanged every time. | — | `process (post)` | Signature checking off, as above. | Agreement on inputs that were not run. |
| Tested implementation | The Rust step function, built for an ordinary computer with overflow checks on, returned the Lean model's number or panicked exactly where the model says it underflows, on 10,300 inputs including the 64-bit boundaries. | — | `step` | This is the source built for the host, not the deployed bytes. | That the Solana build of the same source behaves the same outside the inputs the virtual-machine test reaches. |
| Tested implementation | PERC's TypeScript gave the Lean model's result on 3,000 stepped values, 1500 formula inputs and every step line the program can reach. | — | `percMetricStep, percMetricNextValue, percHoldersValue, percVolumeValue, percProfitValue` | Outside what the program can reach (a last price of zero, a step above 25%) the TypeScript uses unbounded integers and differs from the Rust, which truncates, saturates or panics there. The test counts those lines and does not compare them. | percMetricPostValue (the wait-and-refresh choice) is modelled and proved about, but not compared on generated inputs. |
| Tested implementation | A separate recomputation tool that shares no code with the site recomputes the published example readings to the same values and the same SHA-256 as the site, and names the same three feeds. | — | `percMetricSnapshotText, percMetricEvidence, the three formulas` | The examples are six real readings of 29 Dec 2026, three of them the readings whose hashes Solana held that day. | That a reading's inputs are complete or true. A holders reading lists two counts, not the accounts, so its count cannot be recomputed from the reading; the tool can only count again now. |

### Which bytes run

Applies to: perc-metric at 2eeNrUqBaZGMcLQDLDsW9iiNChxEB729XTV9nswtuj7z (77,560 bytes, SHA-256 e17bfcac8874…); source programs/perc-metric/src/lib.rs, SHA-256 16bf9b9a3262…. PERC's deploy wallet can replace this program: the statement is about these bytes' source only.

Check: `sh scripts/verify-programs.sh`

| Label | Statement | Theorem | Production function | Assumes | Unproven |
| --- | --- | --- | --- | --- | --- |
| Reproduced binary | The number-feed program file the tests run has the SHA-256 of the bytes read back from its address on Solana, and PERC rebuilt it from the published source to those bytes. | — | none | PERC's own rebuild, on PERC's machine. The program builder is not installed where this page's checks last ran, so the rebuild was not repeated in that run. | That anyone outside PERC has repeated the build. That the bytes are correct. PERC's deploy wallet can replace them. |
| Reproduced binary | The coin-price program file the tests run has the SHA-256 of the bytes read back from its address on Solana, which has no upgrade key. | — | none | PERC's own build record. | That anyone outside PERC has repeated the build. That the bytes are correct. |

### Assumed, not verified

Applies to: Both price programs and their posting code.

Check: `None: it is assumed.`

| Label | Statement | Theorem | Production function | Assumes | Unproven |
| --- | --- | --- | --- | --- | --- |
| Unverified assumption | One key PERC's server holds writes every number and every coin price. | — | none | — | The number feeds are not decentralised and not trustless. The program limits how far and how often a number moves; it cannot check the number. For coin prices there is no such limit at all. |
| Unverified assumption | The inputs of each reading are complete and true. | — | none | — | Holder counts come from one RPC provider's paged answer. Fills, deposits and withdrawals are PERC's own saved records of Solana transactions; each carries its signature and can be looked up, but nothing proves the list is complete. |
| Unverified assumption | Solana verifies signatures, discards the writes of a failed instruction and supplies the real slot. | — | none | — | The models take all three as given. |
| Unverified assumption | SHA-256 and Solana's derived addresses bind a feed's address to its terms. | — | none | — | Not modelled in Lean. Tested in the local virtual machine: looser terms at another feed's address are refused. |
| Unverified assumption | The number-feed program is not replaced. | — | none | — | PERC's deploy wallet can upload different bytes to the same address. Every statement here is about the bytes with the listed fingerprint. |
| Unverified assumption | The engine reads a feed account the way its source says and refuses an old price. | — | none | — | The engine is Anatoly Yakovenko's, deployed unchanged. Nothing here proves anything about it. |
| Unverified assumption | The Lean 4 kernel and compiler are sound. | — | none | — | Theorems use at most the three standard axioms the audit prints (propext, Classical.choice, Quot.sound). |

## What the models and tests found

- **A number can lag the real figure by a lot.** A feed moves only when someone posts, one step at a time. On 29 Dec 2026 the holders feed on Solana held 986 while the newest reading was 909, because its last move was about a day earlier.
- **Below 50, a 2% feed cannot move.** With a unit of one cent and a 2% step, a value under 50 has a step worth less than one whole unit, so the posting code keeps posting the same value (nextValue_stuck). Today's values are far above that.
- **The first post of a feed is unbounded.** The step and the wait apply from the second post on (first_post_is_free).
- **A refresh can replace the stored hash.** The program stores the hash of the latest post, moving or not (refresh_may_replace_evidence). The posting code repeats the moving reading's hash on a refresh; the program does not make it.
- **Coin prices have no step and no wait.** The coin-price program accepts any price up to the cap in one post (feed_has_no_movement_limit).
- **A wait can be set so long that a feed never moves again.** The program accepts any wait above zero, up to the largest 64-bit number. The three open feeds use 150 slots.
- **A holders reading cannot be recomputed from itself.** It lists the number of accounts and the number above zero, not the accounts. The recomputation tool counts again from Solana, which is a later moment.
- **The trader-result number is pinned at one below minus 99,999 dollars.** From there it no longer follows the result (profit_pinned).

## Earlier proofs, reviewed

PERC's own guarantees are kept apart from upstream's. The engine's proofs belong to its author and are about his source.

| Area | Where | About | Proves | Still missing |
| --- | --- | --- | --- | --- |
| Governance rules | `programs/perc-governance/PercGov (155 theorems)` | A model, and the 64-bit machine functions proved equal to it. The governance program that ran on mainnet (EZdZ…5j9n, now closed) calls that arithmetic. | Decisions: a proposal passes only when the pass side beats the fail side over the whole window, stands above its opening price, is held to the close and has paid its fees (Promises.lean, Earned.lean); decided once. Conditional coins: each side's total equals the vault while open, a split and merge return the same, a settled pair pays the winning side exactly and the other nothing, no payout while open, a holder can always redeem after a decision (Conditional.lean). Pools: the product never falls on a trade, liquidity is locked while a vote is open, a same-slot push moves no reading, added and removed liquidity is fair to who stays (Pool.lean, PoolMarket.lean). | Account handling: of the pool program's handlers only the decision (op 29) and opening (op 0) have proofs about accounts; the handlers that move tokens have none, and the whole program has no read-bounds certificate. Conservation across the token program calls is not stated. No cost-of-manipulation bound: a buyer who pays the fee and keeps the coin still decides. No theorem ties the reference market's mark to anything. |
| Farms accounting | `programs/perc-farm/PercFarm (30 theorems)` | A model of one fixed reward round. The Rust program that ran on mainnet (5D5L…YnsT, now closed) was compared with it by printed vectors and a replay, not by proof. | Conservation: principal is returned whole and exactly once; rewards paid never exceed the prefunded budget over any history (funded_throughout, rewards_within_budget); the sponsor's refund is the unused remainder. Rounding is against the claimer. Withdrawal: a positive position can always exit, however late (withdrawal_available); no second withdrawal and no replay after others act. Words: payments fit 64 bits when the totals do. | Token transfers and account checks of the Rust program. Multi-round behaviour. That the compiled bytes implement the model: tested on vectors only. |
| Shared vault and Fair Launch | `programs/perc-vault/PercVault (21 theorems, 4 new)` | A model only. No deployed program was built from it; the open vault runs the engine author's program. | Share accounting: minting and paying out round against the actor; a deposit or withdrawal never dilutes the others; a round trip or a split gains nothing; and, new in Phase 6, the same over any sequence of deposits and withdrawals (sequence_keeps_share_value, waiting_costs_nothing). Fair Launch: every committed coin is charged or refunded; a missed target refunds all; allocations stay within the cap. | Everything about the deployed vault program: its share arithmetic, its withdrawal queue, loss allocation when the pool loses, and the stale-price defect it carries. The first deposit (no shares yet) is unspecified in the model. Value changes from trading are not modelled. |
| Settlement and trading | `upstream percolator-lean, not PERC's` | The engine is Anatoly Yakovenko's code, built unchanged at revision a0f07682 and deployed. Its own proofs are upstream's, about upstream's source at upstream's revisions. | Nothing of PERC's. PERC states no theorem about the engine and does not claim upstream's proofs for the deployed bytes. | Any PERC statement about margin, liquidation, settlement or conservation inside the engine. The deployed revision is behind upstream and carries one known price-update defect. |

## Needs an independent security audit

- That the compiled price programs do what their source says, beyond the inputs that were run.
- Account handling in both price programs: owner, size, magic and derived-address checks, and the system-program calls that create accounts.
- How the poster key is derived, stored and used on PERC's server, and who can reach it.
- Whether a wrong or stolen post, moving one step per wait, can be turned into a profit against a market's pool before anyone notices.
- The posting code's data paths: paging, partial reads and the saved trading records the volume and trader-result numbers are computed from.
- The deployed vault program's account handlers, which have no proofs.

No independent audit exists. PERC's own proofs, tests and rehearsals are not one.
