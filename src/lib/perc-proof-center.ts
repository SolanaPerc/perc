/**
 * The proof center's one list: every guarantee PERC states about its own price programs and vault rules, each with
 * its plain statement, exact theorem, source, assumptions, command, program and what stays unproven. Pure data.
 * `/proofs`, `/engineering`, the coverage matrix in `docs/perc-proof-coverage.md` and the public API read this list,
 * and a test checks every theorem named here against the Lean files and their axiom audit.
 *
 * Five labels, never added together and never turned into a score. A Lean theorem is a statement about a written
 * model; that the compiled program behaves like the model is a separate row, and it is a test, not a proof.
 */
export const PERC_PROOF_LABELS = [
  { id: "theorem", title: "Machine-checked theorem", means: "A statement the Lean 4 compiler checked about a written model, under the assumptions listed with it. The model was written by reading a program's source and is compared with that program by tests. It is not a statement about the compiled bytes." },
  { id: "model", title: "Model only", means: "A machine-checked theorem about rules that no deployed program was built from or compared with. It says what such rules would guarantee, and nothing about anything on Solana." },
  { id: "tested", title: "Tested implementation", means: "The real implementation was run on listed inputs and agreed with the model or with a second implementation. Agreement on those inputs, not a proof for all inputs." },
  { id: "binary", title: "Reproduced binary", means: "A program file whose SHA-256 equals the bytes read back from its address on Solana, with the source and toolchain that build it. Says which bytes run, not that they are correct." },
  { id: "assumption", title: "Unverified assumption", means: "Something the guarantees rely on that nobody has verified. Stated so it is not mistaken for a result." },
] as const;
export type PercProofLabel = (typeof PERC_PROOF_LABELS)[number]["id"];

const REPO = "https://github.com/SolanaPerc/perc/blob/main/";
/** Pins. A test recomputes each hash from the files, so a changed source cannot keep an old mapping. */
export const PERC_PROOF_PINS = {
  lean: "Lean 4.36.0 (commit 611c117bfaf7b7ae1cfcf246ce6fba31e8f509e9), no dependencies",
  rust: "rustc 1.99.1 for the host tests; solana-program 2.2 and litesvm 0.18.2 from the committed lockfiles",
  sbf: "Solana platform-tools v1.59 for the program builds",
  metricSource: { file: "programs/perc-metric/src/lib.rs", sha256: "16bf9b9a3262d82264a5464925442d7182ca76bafbffaf93c38da230c2bf4c04" },
  coinSource: { file: "programs/perc-feed/src/lib.rs", sha256: "e98aafbff6e142390b8e65cc237752e2b12411f5e1f5c33bbcf9725ac76595ef" },
  clientSource: { file: "src/lib/perc-metric.ts", sha256: "4ddc3537abcc7d62fc97f16b770070e5021bd22f8e5419f5bee00ea4af82a01e" },
  metricBinary: { file: "programs/perc-metric/build/perc_metric.so", sha256: "e17bfcac88745fcc727c2ff7ef5d94abb2bf305270e3e513a6675d64cb330881", bytes: 77_560, address: "2eeNrUqBaZGMcLQDLDsW9iiNChxEB729XTV9nswtuj7z", replaceable: true },
  coinBinary: { file: "programs/perc-feed/build/perc_feed.so", sha256: "1c8e2864e8392515a980c9983b3e0dc90878017aea2bd2ecb8b2fe112f843d6f", address: "83RJbxVc5AViAdedES6B3njfScLHN9WJzHZeBQLYiYMh", replaceable: false },
  vectors: { file: "programs/perc-oracle/vectors/oracle.txt", sha256: "ec811442313db5100e90a1e2d4a160d5f3a87567600d439779a47ad496065e31", lines: { step: 10_300, next: 3_000, feed: 45, post: 1_600, coin: 300, holders: 300, volume: 600, profit: 600 } },
} as const;

/** The one command that runs everything available: proofs, axiom audits, vectors, differential tests, binary hashes. */
export const PERC_VERIFY_ALL = "sh scripts/verify-all.sh";

export type PercGuarantee = {
  id: string; group: string; label: PercProofLabel;
  /** Plain English. */
  statement: string;
  theorem: { name: string; file: string } | null;
  /** Where the source is. */
  source: string;
  /** The production function the statement is about, when there is one. */
  models: string | null;
  assumes: string; command: string;
  /** The program and revision it applies to. */
  program: string;
  unproven: string;
  /** A supporting lemma: listed in the matrix, folded on the page. */
  helper?: true;
};

const METRIC_PROGRAM = `perc-metric at ${PERC_PROOF_PINS.metricBinary.address} (77,560 bytes, SHA-256 ${PERC_PROOF_PINS.metricBinary.sha256.slice(0, 12)}…); source ${PERC_PROOF_PINS.metricSource.file}, SHA-256 ${PERC_PROOF_PINS.metricSource.sha256.slice(0, 12)}…. PERC's deploy wallet can replace this program: the statement is about these bytes' source only.`;
const COIN_PROGRAM = `perc-feed at ${PERC_PROOF_PINS.coinBinary.address} (SHA-256 ${PERC_PROOF_PINS.coinBinary.sha256.slice(0, 12)}…, no upgrade key); source ${PERC_PROOF_PINS.coinSource.file}, SHA-256 ${PERC_PROOF_PINS.coinSource.sha256.slice(0, 12)}….`;
const CLIENT = `PERC's posting code, ${PERC_PROOF_PINS.clientSource.file} (server side, not a Solana program).`;
const LEAN_ORACLE = "cd programs/perc-oracle && lake build --wfail && lake env lean scripts/AxiomAudit.lean";
const MODEL_GAP = "That the compiled program computes these definitions for every input. The two were compared on generated inputs (see Tested implementation); that is not a proof.";
const METRIC_ASSUMES = "The model in Metric.lean: account checks (owner, size, magic, derived address) and the signer check are booleans; the slot is the clock's.";

type Row = [name: string, statement: string, models: string, extra?: Partial<Pick<PercGuarantee, "assumes" | "unproven" | "helper">>];
const group = (g: string, file: string, program: string, assumes: string, rows: Row[], label: PercProofLabel = "theorem", command = LEAN_ORACLE, unproven = MODEL_GAP): PercGuarantee[] =>
  rows.map(([name, statement, models, extra]) => ({ id: `${g}-${name}`, group: g, label, statement, theorem: { name, file }, source: `${REPO}${file}`, models, assumes, command, program, unproven, ...extra }));

const M = "programs/perc-oracle/PercOracle/MetricProofs.lean", W = "programs/perc-oracle/PercOracle/Words.lean", C = "programs/perc-oracle/PercOracle/Feed.lean",
  F = "programs/perc-oracle/PercOracle/Formulas.lean", P = "programs/perc-oracle/PercOracle/Poster.lean", V = "programs/perc-vault/PercVault/Sequence.lean";

export const PERC_GUARANTEES: PercGuarantee[] = [
  // ------------------------------------------------------------ the number-feed program
  ...group("Number feeds: one post", M, METRIC_PROGRAM, METRIC_ASSUMES, [
    ["post_price_in_bounds", "An accepted post writes a price above zero and at most 1,000,000 dollars, the same in both accounts, equal to value × unit without wrapping, with confidence one and the clock's slot.", "post"],
    ["post_requires_poster", "No post is accepted unless the poster check passed.", "post", { assumes: `${METRIC_ASSUMES} The check itself is "the first account signed and is the fixed poster address"; that a signer flag means a valid signature is the Solana runtime's rule.`, unproven: "That the poster key is used honestly, or that it has not been copied. The key is derived from a seed PERC's server holds." }],
    ["stranger_refused", "A post from anyone else is refused before anything else is looked at.", "post"],
    ["post_keeps_terms", "A post never changes a feed's name, definition hash, unit, step or wait.", "post", { unproven: `${MODEL_GAP} That a feed's address fixes its terms rests on SHA-256 and Solana's derived addresses, which the model does not contain.` }],
    ["post_move_within_step", "After the first post, a post that changes the price moves it by at most max(floor(last × step / 10000), 1) millionths of a dollar, up or down. This is the exact rule, integer rounding included.", "post, step", { assumes: `${METRIC_ASSUMES} The feed is in a valid state (Valid), which every opened feed is and every accepted post keeps.` }],
    ["post_move_within_quarter", "Whatever a feed's terms, a changed price is within a quarter of the last one, or one millionth of a dollar.", "post, step"],
    ["post_wait_respected", "After the first post, a post that changes the price comes no sooner than the slot of the last move plus the feed's wait (a saturating sum).", "post"],
    ["post_wait_exact", "The same without saturation: when last move + wait fits a 64-bit word, the post's slot is at least that.", "post"],
    ["moves_are_spaced", "Two posts that each move the price are at least the feed's wait apart.", "post", { assumes: `${METRIC_ASSUMES} The two posts are consecutive accepted posts and the sum fits a 64-bit word.` }],
    ["refresh_keeps_move_slot", "A post of the unchanged price leaves the price, the value and the slot of the last move as they were, and renews only the slot the engine reads.", "post"],
    ["rejected_keeps_state", "A refused post changes nothing.", "post", { assumes: "In the model a refusal returns no state. On Solana this is the runtime discarding an aborted instruction's writes; the program relies on it for the one refusal that follows its first write (the post counter overflowing, which needs 2^64 posts).", unproven: "Solana's atomicity itself. It is assumed, not modelled." }],
    ["stranger_changes_nothing", "A post from anyone but the poster leaves the feed exactly as it was.", "post"],
    ["post_keeps_valid", "From a valid state, an accepted post leaves a valid state: every stored word fits 64 bits and the record agrees with itself.", "post", { assumes: `${METRIC_ASSUMES} Inputs are 64-bit words and the clock has not gone back.` }],
    ["post_arithmetic_fits", "No intermediate value of an accepted post wraps: the price product fits 64 bits, the 128-bit product in step fits 128 bits, its quotient fits 64 bits, and so does the post counter.", "post, step"],
    ["run_keeps_valid", "Any run of accepted posts from a valid state stays valid and keeps the feed's terms and name.", "post", { assumes: `${METRIC_ASSUMES} A clock that does not go back.` }],
    ["open_valid", "A newly opened feed is valid, carries exactly the terms it was opened with and has no price.", "open", { unproven: `${MODEL_GAP} The address derivation and the account creation are not in the model.` }],
    ["open_refuses", "Terms outside the limits (unit 0 or above the price cap, step 0 or above 25%, wait 0) open nothing, and an open feed cannot be opened again.", "open"],
    ["step_accepts_iff", "A price passes the step check exactly when it is within max(floor(last × step / 10000), 1) of the last price.", "step", { assumes: "last ≥ 1, both prices fit 64 bits, step ≤ 2500." }],
    ["step_no_panic", "From a price of at least one, the subtraction in step cannot underflow.", "step", { assumes: "last ≥ 1, last fits 64 bits, step ≤ 2500." }],
    ["room_exact", "With a step of at most 25% the truncating cast in step truncates nothing.", "step", { helper: true }],
    ["room_le_quarter", "The room of one post is at most a quarter of the last price, or one.", "step", { helper: true }],
    ["accepted_iff", "Acceptance, condition by condition, in the order the source checks.", "post", { helper: true }],
    ["post_ok_iff", "An accepted post writes exactly the next state.", "post", { helper: true }],
  ]),
  ...group("Number feeds: one post", W, METRIC_PROGRAM, "Natural-number arithmetic.", [
    ["mul_fits_u128", "The product of two 64-bit words fits 128 bits, so the widened product in step cannot wrap.", "step", { helper: true }],
    ["satAdd_lt", "A saturating sum fits 64 bits.", "post", { helper: true }],
    ["satAdd_eq", "Without overflow a saturating sum is the sum.", "post", { helper: true }],
    ["satAdd_le", "A saturating sum is never more than the true sum.", "post", { helper: true }],
  ]),
  ...group("Number feeds: the stated exceptions", M, METRIC_PROGRAM, METRIC_ASSUMES, [
    ["first_post_is_free", "Exception: on a feed with no post, the poster's post of any value whose price is above zero and at most the cap is accepted at any slot. The first number is bound by no step and no wait.", "post", { unproven: "Nothing limits the first number but the price cap. For the three open feeds the first posts are already on Solana." }],
    ["refresh_always_accepted", "Exception: the poster can post the unchanged value again at any slot. A refresh is never refused for the wait or the step.", "post"],
    ["refresh_may_replace_evidence", "Exception: every accepted post, a refresh included, replaces the stored snapshot hash and adds one to the post counter. The program does not tie the stored hash to the post that moved the price.", "post", { unproven: "That the stored hash is the hash of the reading the price moved on. PERC's posting code keeps the moving reading's hash on a refresh; the program does not require it." }],
  ]),
  // ------------------------------------------------------------ the coin-price program
  ...group("Coin prices", C, COIN_PROGRAM, "The model in Feed.lean: account and signer checks are booleans; the slot is the clock's.", [
    ["feed_price_in_bounds", "An accepted post writes a price above zero and at most 1,000,000 dollars, a confidence no larger than the price, and the clock's slot.", "post"],
    ["feed_requires_poster", "No post is accepted unless the poster check passed.", "post", { unproven: "That the poster key is used honestly. It is derived from a seed PERC's server holds." }],
    ["feed_rejected_keeps_state", "A refused post changes nothing.", "post", { assumes: "In the model a refusal returns no state; on Solana, the runtime's atomicity." }],
    ["feed_has_no_movement_limit", "What this program does not limit: whatever the account holds, the poster's post of any price from one millionth to 1,000,000 dollars is accepted in one instruction. There is no step and no wait.", "post", { unproven: "Nothing bounds how far a coin price moves in one post. The key decides it." }],
    ["accepted_iff", "Acceptance, condition by condition.", "post", { helper: true }],
    ["post_ok_iff", "An accepted post writes exactly its three words.", "post", { helper: true }],
  ]),
  // ------------------------------------------------------------ the three formulas
  ...group("The three numbers: arithmetic", F, CLIENT, "The inputs a published snapshot lists, taken as given.", [
    ["holders_le_accounts", "The holder count never exceeds the number of accounts listed.", "percHoldersValue"],
    ["holders_cons", "An empty account adds no holder; a funded one adds exactly one.", "percHoldersValue"],
    ["volume_ge_floor", "The volume number is never below one hundred.", "percVolumeValue"],
    ["volume_empty", "With no counted fill the volume number is exactly one hundred.", "percVolumeValue"],
    ["volume_mono", "One more fill never lowers the volume number.", "percVolumeValue"],
    ["volume_perm", "The order in which a snapshot lists its fills does not change the number.", "percVolumeValue"],
    ["micro_rounds_down", "Rounding only lowers a fill: its counted size is at most quantity × price.", "percVolumeValue"],
    ["micro_eq", "A counted fill counts for floor(quantity × price / 1,000,000); the above-zero test in the code changes nothing.", "percVolumeValue"],
    ["dollars_is_floor", "The whole-dollar rounding is the floor on both sides of zero.", "percProfitValue"],
    ["profit_ge_one", "The trader-result number is never below one, so it is never refused for being zero.", "percProfitValue"],
    ["profit_exact", "Above its floor the number is exactly 100,000 plus the floored dollars.", "percProfitValue"],
    ["profit_pinned", "Where the number stops following the result: once traders are down by 99,999 dollars or more it is pinned at one.", "percProfitValue", { unproven: "Nothing makes the number meaningful below that point." }],
    ["sumPos_nonneg", "A sum of amounts above zero is not negative.", "percProfitValue", { helper: true }],
  ], "theorem", LEAN_ORACLE, "That the inputs are complete or true: they are PERC's saved records and one RPC provider's answer. That the TypeScript computes these definitions for every input: the two were compared on generated inputs."),
  // ------------------------------------------------------------ the poster's choice
  ...group("The site's choice of what to post", P, CLIENT, "Valid feed state; unit ≥ 1; step ≤ 2500; prices at most the cap.", [
    ["client_post_accepted", "The value PERC's posting code picks is never refused by the program's rules: before the first post, while waiting (a refresh) and when stepping.", "percMetricPostValue"],
    ["nextValue_passes_step", "The stepped value's price always passes the program's step check.", "percMetricNextValue"],
    ["nextValue_bounds", "The stepped value lies between the last value and the target and never overshoots.", "percMetricNextValue"],
    ["nextValue_moves", "When last value × step ≥ 10000 (one step is worth at least one whole unit) and the target differs, the stepped value differs from the last value: the number can move.", "percMetricNextValue"],
    ["nextValue_stuck", "Where a number is stuck: with a unit above one and a step worth less than one whole unit, the stepped value is the last value whatever the target. With the terms in use (2%, one cent a unit) that is every value below 50; with 10% a step, every value below 10.", "percMetricNextValue", { unproven: "Nothing moves a feed out of that range with this code. The three numbers are far above it today (holders about 900, volume at least 100, trader result near 100,000)." }],
  ], "theorem", LEAN_ORACLE, "That the TypeScript computes these definitions for every input; the stepping function was compared on generated inputs, the wait-and-refresh choice was not. That the server runs this code."),
  // ------------------------------------------------------------ vault sequences
  ...group("Shared vault: share rules", V, "None. The vault open on Solana runs the engine author's program, which was not built from these rules and was not compared with them.", "Whole-unit arithmetic on a vault's coins and shares; nothing changes the vault's value from outside; a vault that already has shares.", [
    ["sequence_keeps_share_value", "Over any sequence of deposits and withdrawals, by anyone, in any order, the coins behind each share never fall.", "none"],
    ["waiting_costs_nothing", "A holder who burns shares after other people's deposits and withdrawals is paid at least as much as before them, up to rounding.", "none"],
    ["step_keeps_share_value", "One deposit or withdrawal never lowers the coins behind each share.", "none", { helper: true }],
    ["no_shares_stays", "A vault without shares never gets any by these rules: the first deposit's rule is not specified.", "none", { helper: true }],
  ], "model", "cd programs/perc-vault && lake build --wfail && lake env lean scripts/AxiomAudit.lean", "Anything about the deployed vault program, trading results that change a vault's value, the withdrawal queue, or the first deposit."),

  // ------------------------------------------------------------ tested implementation
  { id: "tested-metric-bytes", group: "Model against program", label: "tested", theorem: null, models: "process (open, post)", source: `${REPO}programs/perc-metric/runner/tests/lean_model.rs`,
    statement: `The number-feed program file with the mainnet fingerprint gave the same outcome and the same stored words as the Lean model on ${PERC_PROOF_PINS.vectors.lines.post.toLocaleString("en-US")} generated posts across ${PERC_PROOF_PINS.vectors.lines.feed} openings, run in a local Solana virtual machine.`,
    assumes: "Signature checking was switched off in that machine, so the poster's account could be marked as signer without its key: the program's own check ran, ed25519 did not. Inputs come from a fixed-seed generator plus boundary cases.",
    command: "cd programs/perc-metric/runner && cargo test --test lean_model -- --nocapture", program: METRIC_PROGRAM, unproven: "Agreement on inputs that were not run. No statement about all inputs follows." },
  { id: "tested-coin-bytes", group: "Model against program", label: "tested", theorem: null, models: "process (post)", source: `${REPO}programs/perc-metric/runner/tests/lean_model.rs`,
    statement: `The coin-price program file with the mainnet fingerprint agreed with the Lean model on ${PERC_PROOF_PINS.vectors.lines.coin} generated posts, and a refused post left the account unchanged every time.`,
    assumes: "Signature checking off, as above.", command: "cd programs/perc-metric/runner && cargo test --test lean_model -- --nocapture", program: COIN_PROGRAM, unproven: "Agreement on inputs that were not run." },
  { id: "tested-step-source", group: "Model against program", label: "tested", theorem: null, models: "step", source: `${REPO}programs/perc-metric/tests/lean_step.rs`,
    statement: `The Rust step function, built for an ordinary computer with overflow checks on, returned the Lean model's number or panicked exactly where the model says it underflows, on ${PERC_PROOF_PINS.vectors.lines.step.toLocaleString("en-US")} inputs including the 64-bit boundaries.`,
    assumes: "This is the source built for the host, not the deployed bytes.", command: "cd programs/perc-metric && cargo test --test lean_step -- --nocapture", program: METRIC_PROGRAM, unproven: "That the Solana build of the same source behaves the same outside the inputs the virtual-machine test reaches." },
  { id: "tested-client", group: "Model against program", label: "tested", theorem: null, models: "percMetricStep, percMetricNextValue, percHoldersValue, percVolumeValue, percProfitValue", source: `${REPO}src/test/perc-oracle-vectors.test.ts`,
    statement: `PERC's TypeScript gave the Lean model's result on ${PERC_PROOF_PINS.vectors.lines.next.toLocaleString("en-US")} stepped values, ${PERC_PROOF_PINS.vectors.lines.holders + PERC_PROOF_PINS.vectors.lines.volume + PERC_PROOF_PINS.vectors.lines.profit} formula inputs and every step line the program can reach.`,
    assumes: "Outside what the program can reach (a last price of zero, a step above 25%) the TypeScript uses unbounded integers and differs from the Rust, which truncates, saturates or panics there. The test counts those lines and does not compare them.",
    command: "bunx vitest run src/test/perc-oracle-vectors.test.ts", program: CLIENT, unproven: "percMetricPostValue (the wait-and-refresh choice) is modelled and proved about, but not compared on generated inputs." },
  { id: "tested-recompute", group: "Model against program", label: "tested", theorem: null, models: "percMetricSnapshotText, percMetricEvidence, the three formulas", source: `${REPO}scripts/perc-metric/recompute.mjs`,
    statement: "A separate recomputation tool that shares no code with the site recomputes the published example readings to the same values and the same SHA-256 as the site, and names the same three feeds.",
    assumes: "The examples are six real readings of 29 Dec 2026, three of them the readings whose hashes Solana held that day.", command: "node scripts/perc-metric/recompute.mjs docs/perc-metric-examples/volume-on-solana.json --rpc <a Solana RPC address>", program: CLIENT,
    unproven: "That a reading's inputs are complete or true. A holders reading lists two counts, not the accounts, so its count cannot be recomputed from the reading; the tool can only count again now." },

  // ------------------------------------------------------------ reproduced binary
  { id: "binary-metric", group: "Which bytes run", label: "binary", theorem: null, models: null, source: `${REPO}docs/perc-deployment.json`,
    statement: "The number-feed program file the tests run has the SHA-256 of the bytes read back from its address on Solana, and PERC rebuilt it from the published source to those bytes.",
    assumes: "PERC's own rebuild, on PERC's machine. The program builder is not installed where this page's checks last ran, so the rebuild was not repeated in that run.", command: "sh scripts/verify-programs.sh", program: METRIC_PROGRAM,
    unproven: "That anyone outside PERC has repeated the build. That the bytes are correct. PERC's deploy wallet can replace them." },
  { id: "binary-coin", group: "Which bytes run", label: "binary", theorem: null, models: null, source: `${REPO}docs/perc-deployment.json`,
    statement: "The coin-price program file the tests run has the SHA-256 of the bytes read back from its address on Solana, which has no upgrade key.",
    assumes: "PERC's own build record.", command: "sh scripts/verify-programs.sh", program: COIN_PROGRAM, unproven: "That anyone outside PERC has repeated the build. That the bytes are correct." },

  // ------------------------------------------------------------ assumptions
  ...([
    ["one-poster", "One key PERC's server holds writes every number and every coin price.", "The number feeds are not decentralised and not trustless. The program limits how far and how often a number moves; it cannot check the number. For coin prices there is no such limit at all."],
    ["inputs", "The inputs of each reading are complete and true.", "Holder counts come from one RPC provider's paged answer. Fills, deposits and withdrawals are PERC's own saved records of Solana transactions; each carries its signature and can be looked up, but nothing proves the list is complete."],
    ["runtime", "Solana verifies signatures, discards the writes of a failed instruction and supplies the real slot.", "The models take all three as given."],
    ["addresses", "SHA-256 and Solana's derived addresses bind a feed's address to its terms.", "Not modelled in Lean. Tested in the local virtual machine: looser terms at another feed's address are refused."],
    ["replaceable", "The number-feed program is not replaced.", "PERC's deploy wallet can upload different bytes to the same address. Every statement here is about the bytes with the listed fingerprint."],
    ["engine", "The engine reads a feed account the way its source says and refuses an old price.", "The engine is Anatoly Yakovenko's, deployed unchanged. Nothing here proves anything about it."],
    ["lean", "The Lean 4 kernel and compiler are sound.", "Theorems use at most the three standard axioms the audit prints (propext, Classical.choice, Quot.sound)."],
  ] as const).map(([id, statement, unproven]): PercGuarantee => ({ id: `assumption-${id}`, group: "Assumed, not verified", label: "assumption", statement, theorem: null, source: `${REPO}docs/perc-oracle-trust.md`, models: null, assumes: "—", command: "None: it is assumed.", program: "Both price programs and their posting code.", unproven })),
];

/** What the models and tests found that a reader should know. None is hidden behind a passing check. */
export const PERC_PROOF_FINDINGS: readonly { title: string; detail: string }[] = [
  { title: "A number can lag the real figure by a lot", detail: "A feed moves only when someone posts, one step at a time. On 29 Dec 2026 the holders feed on Solana held 986 while the newest reading was 909, because its last move was about a day earlier." },
  { title: "Below 50, a 2% feed cannot move", detail: "With a unit of one cent and a 2% step, a value under 50 has a step worth less than one whole unit, so the posting code keeps posting the same value (nextValue_stuck). Today's values are far above that." },
  { title: "The first post of a feed is unbounded", detail: "The step and the wait apply from the second post on (first_post_is_free)." },
  { title: "A refresh can replace the stored hash", detail: "The program stores the hash of the latest post, moving or not (refresh_may_replace_evidence). The posting code repeats the moving reading's hash on a refresh; the program does not make it." },
  { title: "Coin prices have no step and no wait", detail: "The coin-price program accepts any price up to the cap in one post (feed_has_no_movement_limit)." },
  { title: "A wait can be set so long that a feed never moves again", detail: "The program accepts any wait above zero, up to the largest 64-bit number. The three open feeds use 150 slots." },
  { title: "A holders reading cannot be recomputed from itself", detail: "It lists the number of accounts and the number above zero, not the accounts. The recomputation tool counts again from Solana, which is a later moment." },
  { title: "The trader-result number is pinned at one below minus 99,999 dollars", detail: "From there it no longer follows the result (profit_pinned)." },
];

/** Things only an independent security audit can settle. */
export const PERC_NEEDS_AUDIT: readonly string[] = [
  "That the compiled price programs do what their source says, beyond the inputs that were run.",
  "Account handling in both price programs: owner, size, magic and derived-address checks, and the system-program calls that create accounts.",
  "How the poster key is derived, stored and used on PERC's server, and who can reach it.",
  "Whether a wrong or stolen post, moving one step per wait, can be turned into a profit against a market's pool before anyone notices.",
  "The posting code's data paths: paging, partial reads and the saved trading records the volume and trader-result numbers are computed from.",
  "The deployed vault program's account handlers, which have no proofs.",
];

export const percGuaranteesBy = (label: PercProofLabel): PercGuarantee[] => PERC_GUARANTEES.filter((g) => g.label === label);
/** Case-blind search over a guarantee's own words, theorem and function names. */
export function percGuaranteeSearch(list: readonly PercGuarantee[], text: string, label: PercProofLabel | "all"): PercGuarantee[] {
  const q = text.trim().toLowerCase();
  return list.filter((g) => (label === "all" || g.label === label) && (!q || [g.statement, g.theorem?.name ?? "", g.models ?? "", g.group, g.unproven].some((s) => s.toLowerCase().includes(q))));
}

/**
 * The counts every page and document quotes, from the one list above. Machine-checked theorems split into primary
 * statements and supporting lemmas; model-only results are counted apart and never added to them.
 */
export function percProofCounts(): { theorems: number; primary: number; supporting: number; modelOnly: number; tested: number; binaries: number; assumptions: number } {
  const of = (label: PercProofLabel) => PERC_GUARANTEES.filter((g) => g.label === label), t = of("theorem");
  return { theorems: t.length, primary: t.filter((g) => !g.helper).length, supporting: t.filter((g) => g.helper).length, modelOnly: of("model").length, tested: of("tested").length, binaries: of("binary").length, assumptions: of("assumption").length };
}
/** One sentence every proofs surface carries. */
export const PERC_PROOF_LIMIT = "A proof about a model says what the written rules imply. It does not show that outside data is true, that a posted number is right, or that a deployed program is safe.";
