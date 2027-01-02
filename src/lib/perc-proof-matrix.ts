/** The proof coverage matrix as Markdown, written from the proof center's one list. Pure; used by a script and a test, never by a page. */
import { PERC_GUARANTEES, PERC_NEEDS_AUDIT, PERC_PROOF_FINDINGS, PERC_PROOF_LABELS, PERC_PROOF_PINS, PERC_VERIFY_ALL, PERC_PROOF_LIMIT, percProofCounts } from "./perc-proof-center";

/** Earlier Lean packages, reviewed for Phase 6: what each proves, about what, and the guarantees still missing. */
export const PERC_EARLIER_PROOFS: readonly { area: string; where: string; proves: string; about: string; missing: string }[] = [
  { area: "Governance rules", where: "programs/perc-governance/PercGov (155 theorems)", about: "A model, and the 64-bit machine functions proved equal to it. The governance program that ran on mainnet (EZdZ…5j9n, now closed) calls that arithmetic.",
    proves: "Decisions: a proposal passes only when the pass side beats the fail side over the whole window, stands above its opening price, is held to the close and has paid its fees (Promises.lean, Earned.lean); decided once. Conditional coins: each side's total equals the vault while open, a split and merge return the same, a settled pair pays the winning side exactly and the other nothing, no payout while open, a holder can always redeem after a decision (Conditional.lean). Pools: the product never falls on a trade, liquidity is locked while a vote is open, a same-slot push moves no reading, added and removed liquidity is fair to who stays (Pool.lean, PoolMarket.lean).",
    missing: "Account handling: of the pool program's handlers only the decision (op 29) and opening (op 0) have proofs about accounts; the handlers that move tokens have none, and the whole program has no read-bounds certificate. Conservation across the token program calls is not stated. No cost-of-manipulation bound: a buyer who pays the fee and keeps the coin still decides. No theorem ties the reference market's mark to anything." },
  { area: "Farms accounting", where: "programs/perc-farm/PercFarm (30 theorems)", about: "A model of one fixed reward round. The Rust program that ran on mainnet (5D5L…YnsT, now closed) was compared with it by printed vectors and a replay, not by proof.",
    proves: "Conservation: principal is returned whole and exactly once; rewards paid never exceed the prefunded budget over any history (funded_throughout, rewards_within_budget); the sponsor's refund is the unused remainder. Rounding is against the claimer. Withdrawal: a positive position can always exit, however late (withdrawal_available); no second withdrawal and no replay after others act. Words: payments fit 64 bits when the totals do.",
    missing: "Token transfers and account checks of the Rust program. Multi-round behaviour. That the compiled bytes implement the model: tested on vectors only." },
  { area: "Shared vault and Fair Launch", where: "programs/perc-vault/PercVault (21 theorems, 4 new)", about: "A model only. No deployed program was built from it; the open vault runs the engine author's program.",
    proves: "Share accounting: minting and paying out round against the actor; a deposit or withdrawal never dilutes the others; a round trip or a split gains nothing; and, new in Phase 6, the same over any sequence of deposits and withdrawals (sequence_keeps_share_value, waiting_costs_nothing). Fair Launch: every committed coin is charged or refunded; a missed target refunds all; allocations stay within the cap.",
    missing: "Everything about the deployed vault program: its share arithmetic, its withdrawal queue, loss allocation when the pool loses, and the stale-price defect it carries. The first deposit (no shares yet) is unspecified in the model. Value changes from trading are not modelled." },
  { area: "Settlement and trading", where: "upstream percolator-lean, not PERC's", about: "The engine is Anatoly Yakovenko's code, built unchanged at revision a0f07682 and deployed. Its own proofs are upstream's, about upstream's source at upstream's revisions.",
    proves: "Nothing of PERC's. PERC states no theorem about the engine and does not claim upstream's proofs for the deployed bytes.",
    missing: "Any PERC statement about margin, liquidation, settlement or conservation inside the engine. The deployed revision is behind upstream and carries one known price-update defect." },
];

const cell = (s: string) => s.replaceAll("|", "\\|").replaceAll("\n", " ");
export function percProofMatrix(): string {
  const out: string[] = [];
  out.push("# Proof coverage", "", "Written from `src/lib/perc-proof-center.ts` by `bun scripts/perc-proofs/matrix.ts`; a test fails when this file is not current. The same list is on the site at `/proofs`.", "",
    "Five labels. They are never added together and there is no score.", "");
  for (const l of PERC_PROOF_LABELS) out.push(`- **${l.title}** (${PERC_GUARANTEES.filter((g) => g.label === l.id).length}). ${l.means}`);
  const n = percProofCounts();
  out.push("", `The ${n.theorems} machine-checked theorems are ${n.primary} primary statements and ${n.supporting} supporting lemmas, all about the two price programs' models and the posting code. The ${n.modelOnly} model-only results (shared-vault share arithmetic) are counted apart: the model they are about is not the deployed vault program.`, "", PERC_PROOF_LIMIT);
  out.push("", "No Lean theorem here is a statement about the compiled programs. The deployed Rust programs are **not formally verified**: a Lean model of each was written by reading its source, theorems were proved about the model, and the model was compared with the source and with the deployed program files on generated inputs.", "",
    "## One command", "", "```sh", PERC_VERIFY_ALL, "```", "", "It prints PASS, FAIL or NOT RUN with a reason for every step and exits 0 only when every step ran and passed (2 when a step could not run).", "",
    "## Pins", "", "| What | Pin |", "| --- | --- |",
    `| Lean | ${PERC_PROOF_PINS.lean} |`, `| Rust | ${PERC_PROOF_PINS.rust} |`, `| Program builds | ${PERC_PROOF_PINS.sbf} |`,
    ...[PERC_PROOF_PINS.metricSource, PERC_PROOF_PINS.coinSource, PERC_PROOF_PINS.clientSource, PERC_PROOF_PINS.metricBinary, PERC_PROOF_PINS.coinBinary, PERC_PROOF_PINS.vectors].map((p) => `| \`${p.file}\` | SHA-256 \`${p.sha256}\` |`),
    `| Number-feed program on Solana | \`${PERC_PROOF_PINS.metricBinary.address}\`, replaceable by PERC's deploy wallet |`, `| Coin-price program on Solana | \`${PERC_PROOF_PINS.coinBinary.address}\`, no upgrade key |`, "");
  const groups = [...new Set(PERC_GUARANTEES.map((g) => g.group))];
  out.push("## Every guarantee", "");
  for (const group of groups) {
    const rows = PERC_GUARANTEES.filter((g) => g.group === group), first = rows[0]!;
    out.push(`### ${group}`, "", `Applies to: ${first.program}`, "", `Check: \`${first.command}\``, "", "| Label | Statement | Theorem | Production function | Assumes | Unproven |", "| --- | --- | --- | --- | --- | --- |");
    for (const g of rows) out.push(`| ${PERC_PROOF_LABELS.find((l) => l.id === g.label)!.title}${g.helper ? " (supporting)" : ""} | ${cell(g.statement)} | ${g.theorem ? `\`${g.theorem.name}\` in \`${g.theorem.file.split("/").slice(-1)[0]}\`` : "—"} | ${g.models && g.models !== "none" ? `\`${g.models}\`` : "none"} | ${cell(g.assumes)} | ${cell(g.unproven)} |`);
    out.push("");
  }
  out.push("## What the models and tests found", "");
  for (const f of PERC_PROOF_FINDINGS) out.push(`- **${f.title}.** ${f.detail}`);
  out.push("", "## Earlier proofs, reviewed", "", "PERC's own guarantees are kept apart from upstream's. The engine's proofs belong to its author and are about his source.", "", "| Area | Where | About | Proves | Still missing |", "| --- | --- | --- | --- | --- |");
  for (const e of PERC_EARLIER_PROOFS) out.push(`| ${e.area} | \`${e.where}\` | ${cell(e.about)} | ${cell(e.proves)} | ${cell(e.missing)} |`);
  out.push("", "## Needs an independent security audit", "");
  for (const n of PERC_NEEDS_AUDIT) out.push(`- ${n}`);
  out.push("", "No independent audit exists. PERC's own proofs, tests and rehearsals are not one.", "");
  return out.join("\n");
}
