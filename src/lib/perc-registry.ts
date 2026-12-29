/**
 * PERC's proof registry: every claim the site makes about itself, sorted by the kind of evidence behind it. Pure data,
 * no network. The Proofs page, the public API (`/proofs`, `/research`) and the MCP tools all read this one list, so a
 * claim cannot be worded more strongly in one place than in another. Kinds are never mixed: a matching fingerprint is
 * not a source build, a Lean theorem is a statement about a model, and a test is one path in one environment.
 */
import { PERC_MAINNET_PROGRAMS } from "./perc-mainnet";
import { PERC_FIRST_MARKET } from "./perc-first-market";
import { PERC_VAULT_THEOREMS } from "./perc-vault";

export const PERC_REPO = "https://github.com/SolanaPerc/perc";
const LEAN_ROOT = `${PERC_REPO}/blob/main/programs/perc-governance/PercGov/`;
const tx = (sig: string) => `https://solscan.io/tx/${sig}`;
const account = (address: string) => `https://solscan.io/account/${address}`;

export const PERC_PROOF_KINDS = [
  { id: "model", title: "Mathematical model", means: "A theorem about a written model, checked by the Lean compiler under its stated assumptions. Not a statement about deployed programs or about the whole exchange." },
  { id: "source", title: "Lean source", means: "Lean code that compiles to a program, with theorems proved about that code. Compiling is not deploying, and a theorem about the source is not a theorem about the running bytes." },
  { id: "compiled", title: "Compiled execution", means: "A property established about the compiled program's execution rather than about a model. PERC has none." },
  { id: "build", title: "Reproducible build", means: "A pinned source revision and toolchain that rebuild to the deployed bytes. Says which source produced the bytes, not that they are correct." },
  { id: "bytecode", title: "Mainnet program identity", means: "The program bytes on Solana hash to a published fingerprint and no key can replace them. Says nothing about which source produced them or whether they are correct." },
  { id: "tested", title: "Transaction receipt", means: "One path that ran in one environment: Solana mainnet with real money, or a private copy of Solana. A passing run is not a guarantee for other paths." },
  { id: "review", title: "Independent review", means: "A security or economic review by someone outside PERC. PERC has none." },
  { id: "assumption", title: "Assumption", means: "Things PERC relies on that nobody has verified. Stated so they are not mistaken for proofs." },
  { id: "research", title: "In development", means: "Work that is not finished. Nothing here is open to use on the site." },
] as const;
export type PercProofKind = (typeof PERC_PROOF_KINDS)[number]["id"];

export type PercProofEntry = {
  id: string; kind: PercProofKind; title: string; statement: string;
  /** Short, factual state of the evidence. */
  status: string;
  /** Where it applies. */
  where: "Solana mainnet" | "Private chain" | "Lean model" | "Not deployed" | "Everywhere";
  links: { label: string; url: string }[];
  assumes: string | null; limits: string;
  /** A command or page that lets a reader repeat the check, when there is one. */
  reproduce: string | null;
  program?: { address: string; sha256: string; bytes: number; upgradeAuthority: null };
  theorem?: { name: string; file: string };
};

/** The three engine programs, with the byte lengths recorded when they were read back from mainnet on 27 Dec 2026. */
export const PERC_PROGRAM_RECORDS = [
  { key: "core", name: "Core", does: "Holds the money and enforces every market rule.", bytes: 113_664, ...PERC_MAINNET_PROGRAMS.core },
  { key: "adapter", name: "Price link", does: "Passes the price feed to a market.", bytes: 25_152, ...PERC_MAINNET_PROGRAMS.adapter },
  { key: "matcher", name: "Pool", does: "Quotes the pool's price for each order.", bytes: 35_472, ...PERC_MAINNET_PROGRAMS.matcher },
] as const;

export const PERC_THEOREMS = [
  { name: "one_bad_market_refuses", file: "Connected.lean", title: "Both outcome markets must be admissible", claim: "If either market fails the model's admissibility check, the combined reading is refused.", assumes: "The supplied headers and pairing refer to the intended accounts; admissibility is defined by the model.", limit: "Does not authenticate real Solana accounts or prove an oracle's economic reliability." },
  { name: "reading_in_range", file: "Connected.lean", title: "Accepted readings are bounded and fresh", claim: "Accepted prices are positive, no greater than CAP, and within each pairing's slot-age limit.", assumes: "observeMarkets returned a successful reading under the configured pairing and current slot.", limit: "Does not prove that an external source is honest or continuously available." },
  { name: "open_settles_nothing", file: "Connected.lean", title: "An undecided proposal cannot settle", claim: "A proposal with OPEN status yields no settlement in the conditional-pair model.", assumes: "The model's OPEN status and settlement transition, not a deployed financial contract.", limit: "No live governance rights or payouts are provided by this research." },
  { name: "settled_once", file: "Connected.lean", title: "A modelled pair settles only once", claim: "After a successful settlement, any later proposal yields no second settlement.", assumes: "The first transition returned the settled pair and later calls use that resulting state.", limit: "Does not by itself prove durable transaction reconciliation or replay protection in production." },
  { name: "one_fill_one_step", file: "ConditionalMark.lean", title: "One accepted fill moves the mark by at most one step", claim: "The next mark stays within the configured step of the previous mark.", assumes: "Natural-number model, configured mark rule and the model's accepted fill input.", limit: "A movement bound is not a dollar cost of manipulation; repeated or wash trades remain an economic concern." },
] as const;

/** Further things that ran with real money on mainnet on 28 Dec 2026, each a confirmed transaction. */
export const PERC_MORE_RECEIPTS = [
  { label: "Market counted in PERC launched", note: "SOL / PERC, 10x, 10,000 PERC pool", sig: "5313m3ujjtjEVcdHwmRZZmzCSixpEuoatbK9KKBC5KVF1XwX1FN1StbGFyzduSwsBY6DhtndwyXX2aYgDZ76zUUX" },
  { label: "Long opened in PERC", note: "1,000 PERC deposited, about 2x", sig: "2C7bejdDYhLvRCu1TS1THz4BKgDws8xGUHg5E1JHkKLGhgYxP3zCf1ZWtjgGqGiq89W3fqAC8s3QeatTxqB1WjDa" },
  { label: "Closed and withdrawn in PERC", note: "993.14 PERC back after fees and spread", sig: "5fciUY58SGgj3QEgHP5DGaJZf8sCPyFZvAf9B745jo6f7iPMgZ48Zd1GFexs2PGyG7P4ipLcNbjeX1zrfs3XTDjb" },
  { label: "Coin launched without a wallet, pump.fun", note: "paid to a one-time address", sig: "3tcnMedRWx5wFNCSv9WC4CcSnSBtxbbzYxsdq7kzzfGohV5wsLa8xY9S2dyTJzaTpwZQGSvL6tpEnAs9ABcKRePT" },
  { label: "Its coins and leftover SOL handed over", note: "to the address named at the start", sig: "4u2dsSbNh7k5AmD4ho8Yr8heFCxqcMfTzf5tHFqQs2MyXfbUBF7ZgGwtb6oP1Y8R4XPG5Qa3RhJz13QudMsLNL3x" },
  { label: "Unlaunched no-wallet order returned", note: "the SOL went back, less the network fee", sig: "2x56j7KWr4o6sp8ghHYXixvGw1ZQBkyrZ1v4eZxxTVVomyFSnNXTt9TFQH6hWecpBjgYnB1e9z2ocxmEqtGw39Ed" },
  { label: "Coin launched without a wallet, Meteora", note: "paired with PERC, first buy inside the launch", sig: "5ct3d8BYoymmX4UjwsNXYrZa5LE9uuifeBgiRJTuYksepUM27EyZiYHNoAR5zwQtYJeQx9nTTV7fHUD8aM3TypFg" },
  { label: "PERC account swapped SOL into USDC", note: "signed by the site for a username account, after a rehearsal", sig: "B1gmXMbwXEYAPNBTBEffnDYnWe6D4R5tMLQjJiH4i9mqXTukTfjHp1benH6zsUfo3UwKNCVhefQK12pM7HQP7bc" },
  { label: "PERC account opened a long", note: "2 USDC of margin, about 2x", sig: "Ggo1thtnw5NUP48azQFHqGpbYpBmu8k3Lqz8uWFX1wjwwHSEAcMLXtneurzQ9GanHZY2GjrWd9hTFjXTTg2A6v2" },
  { label: "PERC account closed and took its margin back", note: "1.98 USDC back after fees and spread", sig: "4mWbwqWe9z4k6FttBHAPeYzmYBpV6uWCWchCNpjJdMo6sm5CVhiHrykXNeSvSheP9TcaLfSvMhCY32g4CvugBLU1" },
  { label: "PERC account withdrew to an outside wallet", note: "0.0461 SOL of the 0.05 SOL put in", sig: "wTjkFyA77UumfoSrCVJF6LfqtFKELbiu4nJuwA7cEGFn6nDxmr89qEnhDVbdZL6kLAjLgU3LNterWGCTGNGbcXi" },
  { label: "Account screens clicked through with real money", note: "long opened from the trade screen by a PERC account, 28 Dec 2026", sig: "2Ug5kfVB8ceRPQ9e9MYgQWGvd67MhDHqCcntCJUk8ajq5RcGX839DAK2giBXbGaboMyktHvzyP4FvZpn92PMExqg" },
  { label: "Stop order sent by the waiting-order runner", note: "placed on the trade screen, filled when the price reached it", sig: "26YDv1V9p5Z4LqJKr8cQzzXPqXQmUYJDzGQyv7PnnW1DojKjXvBDYbQAH1aV9J26gjH4oTotT5tnCBfkVijruPUc" },
  { label: "Withdrawal after two-step sign-in", note: "0.044699 SOL back to an outside wallet from the account page", sig: "64aGJPjSTEg1De7XdnqUSHdYhSWJzYDwLW4roQjB9hZga6xxtm5pRjUhFcgEJ4vbkC187Ljd4qtqMDqUEw68bCMU" },
] as const;
/** Built and passed on a private copy of Solana with the mainnet programs, but not yet run with real money. */
export const PERC_PRACTICE_ONLY = [
  "Burning PERC with a market’s trade fees",
  "A coin’s fees opening a position or funding a pool",
  "Gold and pool-priced Bitcoin markets",
  "Markets on pump.fun coins",
  "Trading at 100x",
  "A liquidation in a market counted in PERC",
] as const;

/** What nobody has established. Shown as its own section so it cannot be missed. */
export const PERC_NOT_PROVED = [
  { title: "That anyone outside PERC has repeated the engine rebuild", detail: "PERC rebuilt the three programs from upstream revision a0f07682 on 28 Dec 2026 and got the mainnet fingerprints byte for byte. That was one machine, run by PERC; the recipe is public, and no outside party has reported repeating it." },
  { title: "That the engine has upstream's later changes", detail: "PERC's programs were built from the 18 Dec 2026 revision and cannot be upgraded. On 28 Dec 2026 upstream was 2,106 commits ahead; One later fix applies to PERC's programs: in a market with open positions and a price below a fraction of a cent (below $0.0004 at 10x), a price update can succeed without moving the price. PERC reproduced it on a private chain. The two mainnet markets, both SOL, are far above that range and are not affected. About 40 other upstream changes are not reviewed yet. Details are in docs/perc-state.md in the public repository." },
  { title: "That the engine is safe", detail: "No outside security review has been done. Programs that cannot be changed can still contain mistakes, and those mistakes cannot be patched." },
  { title: "That the whole exchange is formally verified", detail: "The Lean theorems listed here are about models: of governance rules, of vault share rules and of PERC's two price programs. The governance program on mainnet computes its model's arithmetic, but its handlers that move money have no proofs. The price programs are Rust; their models were written by reading the source and compared with the deployed bytes on generated inputs, which is a test and not a proof. No theorem is about compiled execution, the trading programs, the website or the site-held keys." },
  { title: "That price feeds are honest or always available", detail: "Markets follow a Pyth account, an Orca pool or a price the site itself posts. A stale feed pauses a market; a wrong feed would misprice it." },
  { title: "That site-held keys cannot misbehave", detail: "The liquidation runner, burn wallets, price poster and PERC account wallets are keys the site holds. Their rules are code on a server, not locks on Solana." },
  { title: "That anyone has endorsed PERC", detail: "PERC uses Anatoly Yakovenko's open Percolator engine. He, Solana Labs and the Solana Foundation have not reviewed or endorsed it." },
] as const;

/** Open questions for researchers. None carries a funded reward: PERC advertises no bounty it has not funded. */
export const PERC_RESEARCH_PROBLEMS = [
  { id: "rebuild", area: "Verification", title: "Reproduce the engine bytes from source", ask: "Run scripts/rebuild-engine.sh on your own machine, ideally in a published container image, and report the three SHA-256 values you get.", why: "PERC's rebuild matched the mainnet fingerprints; an outside repetition makes that more than PERC's word." },
  { id: "takeover", area: "Liquidation", title: "Loss bounds of takeover-and-close", ask: "State and check the conditions under which a liquidator that takes over a position and closes it against the pool in one transaction can end with a position or a loss.", why: "The runner refuses such moves by rehearsal; a stated bound would not depend on the rehearsal." },
  { id: "leverage", area: "Risk", title: "Offered leverage against price-step limits", ask: "For the engine's price step and maintenance margin, find the largest leverage at which an account is always liquidatable before its margin is exhausted, across feed delays up to the pause limit.", why: "Offered leverage is measured on a private chain today, not derived." },
  { id: "pool-price", area: "Oracles", title: "Cost to move a pool-priced market", ask: "For a market priced from one Orca pool, bound the cost of moving the pool price far enough to drain the market's pool, as a function of pool depth and market size.", why: "It decides which coins may be listed without an independent feed." },
  { id: "conditional-binding", area: "Lean governance", title: "Authenticated bindings for conditional markets", ask: "The second governance program binds two engine markets to one proposal through a pair record it writes itself. Prove, over the transaction model, that its reader cannot be handed unrelated accounts.", why: "The binding is tested in a local virtual machine, not proved." },
  { id: "wash", area: "Lean governance", title: "Economic cost of moving a trade-derived mark", ask: "The model bounds a mark's movement per fill by volume. Give a cost bound that accounts for wash trading where only fees are paid.", why: "A volume bound alone is not a cost of manipulation." },
  { id: "vault", area: "Liquidity", title: "Share accounting for a shared vault", ask: "Review the shared vault design: share price under open positions, loss allocation, withdrawal queue and unsettled debt. Find an input that breaks conservation.", why: "No shared vault will be deployed before its accounting is reviewed." },
] as const;
export const PERC_DISCLOSURE = {
  how: `Report a vulnerability privately through ${PERC_REPO}/security/advisories/new. Do not open a public issue for it.`,
  rules: "Test only against your own accounts, a local validator or devnet. Do not attack production users, drain pools you do not own or take funds. No reward is promised: no bounty is funded today.",
} as const;

const receipt = (id: string, title: string, note: string, sig: string): PercProofEntry => ({
  id, kind: "tested", title, statement: `${title}: ${note}.`, status: "Confirmed transaction, real money", where: "Solana mainnet",
  links: [{ label: "Transaction on Solscan", url: tx(sig) }], assumes: null,
  limits: "Shows that this one transaction succeeded. It is a project-funded test, not outside usage.", reproduce: "Open the transaction and read its accounts, instructions and result.",
});

export const PERC_PROOF_REGISTRY: PercProofEntry[] = [
  ...PERC_PROGRAM_RECORDS.map((p): PercProofEntry => ({
    id: `program-${p.key}`, kind: "bytecode", title: `${p.name} program`, statement: `${p.does} The ${p.bytes.toLocaleString("en-US")} bytes at this address hash to the published fingerprint and the program has no upgrade key.`,
    status: "Read live at the top of this page", where: "Solana mainnet",
    links: [{ label: "Program on Solscan", url: account(p.address) }, { label: "Provenance statement", url: `${PERC_REPO}/blob/main/docs/perc-build-provenance.md` }],
    assumes: "The published fingerprint is the one recorded when the program was deployed on 27 Dec 2026.",
    limits: "PERC rebuilt these bytes from upstream revision a0f07682 on 28 Dec 2026; no outside party has repeated it. Says nothing about correctness.",
    reproduce: "sh scripts/verify-programs.sh (public repository, no keys) or GET /api/public/v1/programs",
    program: { address: p.address, sha256: p.elf, bytes: p.bytes, upgradeAuthority: null },
  })),
  ...PERC_THEOREMS.map((t): PercProofEntry => ({
    id: `lean-${t.name}`, kind: "model", title: t.title, statement: t.claim, status: "Lean 4 source, checked by lake build", where: "Lean model",
    links: [{ label: `${t.name} in ${t.file}`, url: `${LEAN_ROOT}${t.file}` }], assumes: t.assumes,
    limits: `${t.limit} A theorem about the model. The governance program on mainnet (EZdZ…5j9n, one realm open on /governance) calls this arithmetic, but most of its account handling is unproven.`,
    reproduce: "cd programs/perc-governance && lake build --wfail (Lean 4.36.0, no dependencies)", theorem: { name: t.name, file: `programs/perc-governance/PercGov/${t.file}` },
  })),
  ...PERC_VAULT_THEOREMS.map((t): PercProofEntry => ({
    id: `lean-vault-${t.name}`, kind: "model", title: t.title, statement: t.claim, status: "Lean 4 source, checked by lake build", where: "Lean model",
    links: [{ label: `${t.name} in ${t.file}`, url: `${PERC_REPO}/blob/main/programs/perc-vault/PercVault/${t.file}` }], assumes: "Whole-unit arithmetic on the vault's value and shares as given; the vault's value itself comes from the engine's pool and is not modelled.",
    limits: "A statement about share and allocation arithmetic only. No program was built from these rules: the vault open on Solana runs the engine author's own vault program, whose arithmetic these theorems do not cover, and Fair Launch has no program.",
    reproduce: "cd programs/perc-vault && lake build --wfail (Lean 4.36.0, no dependencies)", theorem: { name: t.name, file: `programs/perc-vault/PercVault/${t.file}` },
  })),
  receipt("mainnet-launch", "Market launched", "SOL / USDC at 10x with a 100 USDC pool", PERC_FIRST_MARKET.launch),
  receipt("mainnet-long", "Long opened and closed", "2 USDC of margin", PERC_FIRST_MARKET.long),
  receipt("mainnet-short", "Short opened and closed", "on the same account", PERC_FIRST_MARKET.short),
  receipt("mainnet-withdraw", "Margin withdrawn", "back to the trader's wallet", PERC_FIRST_MARKET.withdraw),
  receipt("mainnet-liquidation", "Position liquidated", "by the liquidation runner at 10x", PERC_FIRST_MARKET.liquidation),
  ...PERC_MORE_RECEIPTS.map((r, i) => receipt(`mainnet-more-${i + 1}`, r.label, r.note, r.sig)),
  ...PERC_PRACTICE_ONLY.map((title, i): PercProofEntry => ({
    id: `private-${i + 1}`, kind: "tested", title, statement: `${title}: the whole path passed on a private copy of Solana running the mainnet programs.`, status: "Private chain only, not yet run with real money", where: "Private chain",
    links: [{ label: "How these runs are made", url: `${PERC_REPO}/blob/main/docs/verification.md` }], assumes: "The private chain behaves like mainnet for this path.",
    limits: "No mainnet transaction exists for this. Outside services such as swap routes were not part of every run.", reproduce: null,
  })),
  ...PERC_NOT_PROVED.map((n, i): PercProofEntry => ({
    id: `assumed-${i + 1}`, kind: "assumption", title: n.title.replace(/^That /, "").replace(/^./, (c) => c.toUpperCase()), statement: n.detail, status: "Not established", where: "Everywhere", links: [], assumes: null,
    limits: "This is something PERC relies on or has not shown. Treat it as unverified.", reproduce: null,
  })),
  { id: "source-governance", kind: "source", title: "On-chain Lean governance program", statement: "PERC's governance handlers written in Lean for the Lean Percolator: the program compiles, and theorems are proved about the same code it builds from.", status: "Compiled bytes on mainnet at EZdZ…5j9n, upgraded to the pool-priced program on 29 Dec 2026 and read back equal; one USDC realm open, no proposal yet", where: "Solana mainnet",
    links: [{ label: "On-chain Lean sources", url: `${PERC_REPO}/tree/main/programs/perc-governance/onchain` }],
    assumes: "The pinned Lean toolchain and the lean-svm compiler behave as recorded.",
    limits: "Deployed is not reviewed. One realm was opened on mainnet on 29 Dec 2026 and that is the only transaction that has used the program: no proposal has been opened, traded or decided. PERC's deploy wallet can still replace the program.",
    reproduce: "cd programs/perc-governance/onchain && lake build --wfail" },
  { id: "build-manifest", kind: "build", title: "Machine-readable deployment manifest", statement: "Every program PERC runs, with its address, code account, SHA-256, byte length, upgrade authority, the upstream revision and toolchain pins behind it, and which rules the programs enforce versus which only the website applies.", status: "Written from the same constants the site uses", where: "Solana mainnet",
    links: [{ label: "docs/perc-deployment.json", url: `${PERC_REPO}/blob/main/docs/perc-deployment.json` }, { label: "API endpoint", url: "https://solanapercolator.com/api/public/v1/deployment" }],
    assumes: "The fingerprints recorded when each program was deployed are the ones still on chain; /programs reads them back now.",
    limits: "A manifest records what is deployed. It does not show that the source is correct or that anyone outside has rebuilt it.",
    reproduce: "bun scripts/perc-deployment/manifest.ts, then sh scripts/verify-programs.sh" },
  { id: "research-governance", kind: "research", title: "Lean governance program", statement: "Decision-market rules written in Lean for Toly's Lean Percolator, with a candidate on-chain program that computes only functions proved equal to those rules.", status: "On mainnet since 28 Dec 2026; pool-priced program and one USDC realm open on /governance since 29 Dec 2026; no proposal yet; unreviewed", where: "Solana mainnet", links: [{ label: "Lean sources", url: `${PERC_REPO}/tree/main/programs/perc-governance` }, { label: "Program on Solscan", url: "https://solscan.io/account/EZdZk9MtAW4PtfYQPoBRZYsgvmBSTN6Bkrs2AhQH5j9n" }], assumes: null, limits: "Gives PERC holders no governance rights and decides nothing about PERC trading: the one open realm is counted in USDC and has had no proposal. It was deployed and opened without an outside review, at the owner's decision.", reproduce: "cd programs/perc-governance && lake build --wfail" },
  { id: "research-rebuild", kind: "build", title: "Reproducible engine build", statement: "A pinned upstream revision, toolchain and container that rebuild the three programs to the published fingerprints.", status: "Done once by PERC on 28 Dec 2026: revision a0f07682 rebuilds to the three mainnet fingerprints", where: "Not deployed", links: [{ label: "Recipe and result", url: `${PERC_REPO}/blob/main/docs/perc-build-provenance.md` }], assumes: null, limits: "One machine, run by PERC, no published container image; not repeated by an outside party.", reproduce: "bash scripts/rebuild-engine.sh (public repository, about ten minutes, no keys)" },
  { id: "research-vault", kind: "research", title: "Shared liquidity vault and Fair Launch", statement: "Pools that many depositors can share and fund together: share accounting, a withdrawal queue, loss allocation, and a raise with one ratio for everyone and refunds.", status: "One vault open on mainnet since 29 Dec 2026 on the author's patched program (56zn…51h7), 10 USDC cap, wallet-signed deposits on /shared-vault; the first program (37e2…SmTp) is unused; Fair Launch has no program", where: "Solana mainnet", links: [{ label: "Design", url: `${PERC_REPO}/blob/main/docs/perc-shared-vault-design.md` }, { label: "Lean rules", url: `${PERC_REPO}/tree/main/programs/perc-vault` }, { label: "Private-chain run", url: `${PERC_REPO}/blob/main/docs/perc-vault-test.md` }], assumes: null, limits: "Unreviewed and small on purpose: one vault, capped at 10 USDC, behind one market. The patched program can still be replaced by PERC's deploy wallet, its author left one gap open and removed the vault from his repository, and the engine's stale-price defect is not fixed by it. No Fair Launch escrow program is written. Every other pool belongs to its launcher.", reproduce: "cd programs/perc-vault && lake build --wfail; the private-chain run is programs/pumpfolio-perps/trading/rehearse-vault.ts" },
  { id: "research-governance-integration", kind: "research", title: "PERC's governance program next to the engine", statement: "A second compiled governance program reads the engine's 464-byte market accounts, runs a PASS/FAIL pair from money in to payout, and writes decisions that the engine's own Incentives program applies and cancels. Shown in a local virtual machine with the engine's own bytes.", status: "Was on mainnet at EZdZ…5j9n from 28 to 29 Dec 2026 and never used there; replaced at that address by the pool-priced program on 29 Dec 2026. 11 stories pass in LiteSVM; not reviewed by anyone outside PERC", where: "Solana mainnet", links: [{ label: "What runs and what is missing", url: `${PERC_REPO}/blob/main/docs/perc-governance-integration.md` }, { label: "The layout test", url: `${PERC_REPO}/blob/main/src/test/perc-governance-layout.test.ts` }], assumes: "That LiteSVM runs these programs as a validator would.", limits: "A fill's price is named by its two signers and checked against nothing, and no fee is taken, so the two marks are not manipulation-resistant. The nine new handlers have no proofs about accounts; only the arithmetic they call is proved. The compiler's read-bounds check gave no certificate. This program no longer runs on mainnet: the address now holds the pool-priced program.", reproduce: "programs/perc-governance/scripts/build-onchain.sh /tmp/perc-gov && cd programs/perc-governance/runner && cargo test --locked" },
];

/** Entries matching a search text and an optional kind. Matching is on visible words, addresses and theorem names. */
export function percProofSearch(entries: readonly PercProofEntry[], text: string, kind: PercProofKind | "all" = "all"): PercProofEntry[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter((e) => {
    if (kind !== "all" && e.kind !== kind) return false;
    const hay = [e.title, e.statement, e.status, e.where, e.limits, e.assumes ?? "", e.program?.address ?? "", e.program?.sha256 ?? "", e.theorem?.name ?? "", e.theorem?.file ?? ""].join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/**
 * The order a reader is walked through the kinds of evidence: what is on chain now, then what produced those bytes,
 * then what has actually run, then what is proved about a model, then what is only assumed, then what is not built.
 * Every kind appears exactly once, including the two PERC has nothing for.
 */
export const PERC_WALK_ORDER = ["bytecode", "build", "tested", "model", "source", "assumption", "research", "compiled", "review"] as const;

/** One step of the guided walkthrough: a kind of evidence and the single entry that stands for it, or none. */
export type PercWalkStep = { kind: PercProofKind; entry: PercProofEntry | null };

/**
 * Picks one representative entry per kind of evidence, in reading order, so a visitor gets a path through the registry
 * instead of a filtered list. The representative is the first entry of that kind in the registry, so the walkthrough
 * can never drift from the list it summarises. Kinds with no entry come back with none, and the page says so.
 */
export function percWalkthrough(entries: readonly PercProofEntry[]): PercWalkStep[] {
  return PERC_WALK_ORDER.map((kind) => ({ kind, entry: entries.find((e) => e.kind === kind) ?? null }));
}
