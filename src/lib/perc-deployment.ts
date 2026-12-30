/**
 * PERC's machine-readable deployment manifest: every program PERC runs on Solana, the source it came from, what the
 * deployed programs themselves refuse, and what only the website applies. Pure data built from the same constants the
 * app uses, so a page, an API response and a downloaded file cannot disagree with each other.
 *
 * This is the one canonical list. `docs/perc-deployment.json` is written from it, `scripts/verify-programs.sh` reads
 * that file, and the public documents' tables are filled from it. A program is added here and nowhere else.
 *
 * Nothing here is a security claim. `programEnforced` lists rules the engine checks on chain; `siteEnforced` lists
 * rules the website applies before it builds a transaction — a visitor who builds their own transaction is not bound
 * by them. The whole system has not been independently audited.
 */
import { PERC_MAINNET_DEPLOYER, PERC_MAINNET_GENESIS, PERC_MAINNET_PROGRAMS, PERC_MAINNET_READ_RPC } from "./perc-mainnet";
import { PERC_MARGINS, PERC_NET, percExplorer } from "./perp-network";
import { PERC_REPO } from "./perc-registry";

export const PERC_DEPLOYMENT_SCHEMA = "perc-deployment/v1";

/** The upstream source the engine bytes came from, and the toolchain pins that produced them. */
export const PERC_ENGINE_SOURCE = {
  repository: "https://github.com/aeyakovenko/percolator-lean",
  revision: "a0f07682dd3add187260e7fa8e16fa7c1adcffb2",
  revisionDate: "2026-12-18",
  toolchain: {
    lean: "4.36.0",
    leanSvm: "d3694c162d7f2921cbada334524c6052174c962c",
    irisLean: "40e6418437a794dcd0429bfbe4d6b60fdafb2ecd",
    batteries: "b4b25a3886a16daacaf6615c2eea7170a6e8f458",
    quote4: "ff055a2fcc835935e0ae607339b455a5f5896b4b",
  },
  buildScript: "scripts/rebuild-engine.sh",
  verifyScript: "scripts/verify-programs.sh",
  provenance: `${PERC_REPO}/blob/main/docs/perc-build-provenance.md`,
  /** PERC rebuilt this revision to the mainnet fingerprints on 28 Dec 2026; nobody outside PERC has reported doing the same. */
  independentlyRepeated: false,
} as const;

export type PercDeployedProgram = {
  key: string;
  name: string;
  role: string;
  address: string;
  /** The account that holds the program's code; the fingerprint covers its bytes past the 45-byte loader header. */
  codeAccount: string;
  sha256: string;
  bytes: number;
  /** Null means nobody can replace the bytes at this address; otherwise the wallet that still can. */
  upgradeAuthority: string | null;
  origin: "upstream engine, deployed unchanged" | "PERC's own code";
  /** Where the bytes came from. `build` is the command that turns that source into these bytes. */
  source: { repository: string; revision: string; target: string; build?: string } | null;
  deployedAt: string;
  /** How the program is used today, in one word for tables: `in use`, `experimental` (open, small, unreviewed) or `unused`. */
  use: "in use" | "experimental" | "unused";
  /** A few words on that use, for a table cell. */
  summary: string;
  status: string;
  verify: string;
};

/**
 * The vault program on mainnet. Its author wrote it for this engine; PERC compiled it from the same revision as the
 * engine it runs, deployed it with no upgrade key and read it back byte for byte. It is superseded by its author's
 * patched version below: no vault has been opened with this first program and the site builds no transaction for it. Kept here as plain values so the manifest stays free of Solana libraries;
 * `src/test/perc-deployment.test.ts` fails if these drift from `perc-vault-tx.ts`.
 */
export const PERC_DEPLOYMENT_VAULT = {
  address: "37e2nhoxrzRPFysHd7F3kTva1k1BHu9u1GUQeUHDSmTp",
  codeAccount: "Cb8ZA6FAg7472wtS4XtXhyCSDaiN5cDY2JbLgs8VjPqb",
  sha256: "abffc0196a2bdc86a626a7eb5907c8e02cafad9fe3747482a328303d870ec4e2",
  bytes: 69_120,
  deployTransaction: "26YNzETMveEyFEzpqHe8W1axr4fX9cA3ssmHeJ9MyK1kvPadBgX1pzNKLZsPm5fUVhcFPeMGGphPexYbiefBgReF",
} as const;

/**
 * PERC's Lean governance program (`PercChain.Core.dispatch`) on mainnet, deployed 28 Dec 2026 at the owner's decision
 * Upgraded 29 Dec 2026 to the pool-priced version (`PercChain.Pools.dispatch`, 39,936 bytes): prices come from per-side
 * pools, buys pay a burned fee toward `minBurn`, and op 29 is proved over accounts (`PoolsDecideProofs.lean`). Five
 * handlers have individual read-bounds certificates; the whole program has none at this toolkit commit. Unreviewed and
 * replaceable by PERC's deploy wallet. One USDC realm is open since 29 Dec 2026 (`PERC_GOV_REALM` in
 * `perc-governance.ts`, shown on /governance); no proposal has been opened in it.
 */
export const PERC_DEPLOYMENT_GOVERNANCE = {
  address: "EZdZk9MtAW4PtfYQPoBRZYsgvmBSTN6Bkrs2AhQH5j9n",
  codeAccount: "9JA4u5yEULZyrvK7gMGMFhzwHZkik62qR3J3MzJX8dJf",
  sha256: "2dbfe7cf93d063b13012b29ab265518b6ce22a7a7f243bbb7b93d018d502a1a1",
  bytes: 39_936,
  upgradeAuthority: "7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB",
  deployTransaction: "66nRutceFBmUWqSPv2QDJjS8wNCozihs6JfyHmqGTjyZmbQfaycYvJFaqt4G7jb1HowYdTX9xjm7jC32KgmEVEN9",
} as const;

/**
 * The vault's author patched it on 22 Dec 2026 (upstream 5dc01fcb). PERC compiled that revision to the fingerprint its
 * author pinned, ran it with the mainnet engine on a private chain, and deployed it on 28 Dec 2026 at the owner's word.
 * PERC's deploy wallet may still replace it. One vault is open on it since 29 Dec 2026 with a 10 USDC cap, and
 * /shared-vault takes wallet-signed deposits into it.
 */
export const PERC_DEPLOYMENT_VAULT_PATCHED = {
  address: "56znbX2QbED7GoPYDRjw7Y8RGPnBGoVTEzYtCKjZ51h7",
  codeAccount: "46EF8pHQBt4ZragGG7zTbXVEGKFAuADKZk8Zap5JGwmE",
  sha256: "18aaa6b5efe8f7898950f5e7e006977842bf1ed4549540017b70e8952fe4af86",
  bytes: 74_192,
  upgradeAuthority: "7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB",
  deployTransaction: "5jxQjfwcpXsk1Eo1Lscg22zUSktkedWgZhFKv3QS3A2Bwvdm3baXgerAoLKMCctbXb7XfWHypGVfJJtvpFrZAHHT",
} as const;

/**
 * PERC's metric-feed program: price accounts for markets on numbers that are not coin prices. Deployed 28 Dec 2026 at
 * the owner's word. One site-held key is the only writer. Three feeds are open since 29 Dec 2026, each
 * pricing one market.
 */
export const PERC_DEPLOYMENT_METRIC = {
  address: "2eeNrUqBaZGMcLQDLDsW9iiNChxEB729XTV9nswtuj7z",
  codeAccount: "43eepXPnFZ7Z52VjFjFR3t4Q9mTeXfPtjoNZDiQCb6D9",
  sha256: "e17bfcac88745fcc727c2ff7ef5d94abb2bf305270e3e513a6675d64cb330881",
  bytes: 77_560,
  upgradeAuthority: "7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB",
  deployTransaction: "4uCLzPu9NtXHwDGfW6izBvGcUkfqoX6sNpi8G6n9tEagbyohpLBmaaaP12rMwhsBgtSeXxpfN2ahSErV89AakSt8",
} as const;

/**
 * PERC's farm program (`programs/perc-farm-solana`), deployed 28 Dec 2026 at the owner's word; PERC's deploy wallet can
 * still replace it. Plain values, so the manifest stays free of Solana libraries; `src/test/perc-deployment.test.ts`
 * fails if they drift from `PERC_FARM_DEPLOY` in `perc-farm-chain.ts`.
 */
export const PERC_DEPLOYMENT_FARM = {
  address: "5D5L4tTaPFKjdQvvg3gc7T3ib2T7f1YLP4kXcTGtYnsT",
  codeAccount: "GRXpTkhh3yYrjWC1hDq4e5aknNhJdRorKqa2NBMPM66m",
  sha256: "71e1048821eef842d72266d6a78822558711089dc3764feb06c80552395f326d",
  bytes: 96_232,
  upgradeAuthority: "7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB",
  deployTransaction: "LC3BMZNLEvoPfVWUakjHDv9qEwSnrw5bVA1v4D9qnsFFzNf3fks5my9yAkMJj2NyJSKQWFz4PkBihpaxPW3hfPu",
} as const;

/**
 * PERC's own price-account program, which lets a market follow a coin that has no oracle. Read back from mainnet on
 * 28 Dec 2026 with the same method as `scripts/verify-programs.sh`. `src/test/perc-deployment.test.ts` fails if the
 * address drifts from `perc-meme.ts`.
 */
export const PERC_DEPLOYMENT_FEED = {
  address: "83RJbxVc5AViAdedES6B3njfScLHN9WJzHZeBQLYiYMh",
  codeAccount: "4W3A8fSJVM7tC8A1m6ywrQoimM1WFw76gzqWA2YXvFjv",
  sha256: "1c8e2864e8392515a980c9983b3e0dc90878017aea2bd2ecb8b2fe112f843d6f",
  bytes: 67_432,
} as const;

/**
 * The public commit that carries `programs/perc-feed`. It is set to the commit the source was published in, so the
 * chain from these bytes back to their source has one named point. `src/test/perc-deployment.test.ts` refuses a
 * placeholder, so this cannot be pushed unfilled.
 */
export const PERC_FEED_SOURCE_REVISION = "8f71cdb2ffe5e7761dc074fa9968ec2654b051e3";

/** Where the price-account program's source lives, and the command that rebuilds the deployed bytes from it. */
export const PERC_FEED_SOURCE = {
  repository: PERC_REPO,
  revision: PERC_FEED_SOURCE_REVISION,
  target: "programs/perc-feed",
  build: "cargo-build-sbf 4.3.0 --tools-version v1.57 --arch v3",
} as const;

const upstream = (target: string) => ({ repository: PERC_ENGINE_SOURCE.repository, revision: PERC_ENGINE_SOURCE.revision, target });

export const PERC_DEPLOYED_PROGRAMS: readonly PercDeployedProgram[] = [
  {
    key: "core", name: "Core", role: "Holds the money and enforces every market rule.",
    address: PERC_MAINNET_PROGRAMS.core.address, codeAccount: "Eb36Xtr8mUff22s5jfXfhHoiHkj66LkCYKogeeKaSpvP",
    sha256: PERC_MAINNET_PROGRAMS.core.elf, bytes: 113_664, upgradeAuthority: null,
    origin: "upstream engine, deployed unchanged", source: upstream("Percolator.Core.entrypoint"),
    deployedAt: "2026-12-27", use: "in use", summary: "In use", status: "Live. Markets are open and have been traded with real money.",
    verify: "sh scripts/verify-programs.sh",
  },
  {
    key: "adapter", name: "Price link", role: "Passes the price feed to a market.",
    address: PERC_MAINNET_PROGRAMS.adapter.address, codeAccount: "2xv3jKu7TCAHrgpYGS31HZ3JMAVQUkQCis2xGjNJGrB3",
    sha256: PERC_MAINNET_PROGRAMS.adapter.elf, bytes: 25_152, upgradeAuthority: null,
    origin: "upstream engine, deployed unchanged", source: upstream("Percolator.OracleAdapter.entrypoint"),
    deployedAt: "2026-12-27", use: "in use", summary: "In use", status: "Live.", verify: "sh scripts/verify-programs.sh",
  },
  {
    key: "matcher", name: "Pool", role: "Quotes the pool's price for each order.",
    address: PERC_MAINNET_PROGRAMS.matcher.address, codeAccount: "5dvAUUMjxs5RtfwexN8kYpExofJpWQoCtkh4de1ndbR4",
    sha256: PERC_MAINNET_PROGRAMS.matcher.elf, bytes: 35_472, upgradeAuthority: null,
    origin: "upstream engine, deployed unchanged", source: upstream("Percolator.OracleAmmMatcher.entrypoint"),
    deployedAt: "2026-12-27", use: "in use", summary: "In use", status: "Live.", verify: "sh scripts/verify-programs.sh",
  },
  {
    key: "vault", name: "Trading vault", role: "Lets many depositors share one market pool through an address only the program can sign for.",
    address: PERC_DEPLOYMENT_VAULT.address, codeAccount: PERC_DEPLOYMENT_VAULT.codeAccount,
    sha256: PERC_DEPLOYMENT_VAULT.sha256, bytes: PERC_DEPLOYMENT_VAULT.bytes, upgradeAuthority: null,
    origin: "upstream engine, deployed unchanged", source: upstream("Percolator.PercolatorVault"),
    deployedAt: "2026-12-28", use: "unused", summary: "Unused; superseded by the patched vault",
    status: "Deployed and byte-matched, but unused and superseded: no vault has been opened with this program, the site builds no transaction for it, and it must not take public deposits. Its author patched it on 22 Dec and removed it from his repository on 23 Dec; this is the 18 Dec revision. The vault that is open runs on the patched program listed below.",
    verify: "sh scripts/verify-programs.sh",
  },
  {
    key: "feed", name: "Price accounts", role: "Holds a coin's price for a market that has no oracle; only the site's poster key may write it.",
    address: PERC_DEPLOYMENT_FEED.address, codeAccount: PERC_DEPLOYMENT_FEED.codeAccount,
    sha256: PERC_DEPLOYMENT_FEED.sha256, bytes: PERC_DEPLOYMENT_FEED.bytes, upgradeAuthority: null,
    origin: "PERC's own code", source: PERC_FEED_SOURCE,
    deployedAt: "2026-12-27", use: "in use", summary: "In use; prices posted by a site-held key",
    status: "Live for coin markets. The price it holds comes from a key the site holds, so it is not an independent oracle.",
    verify: "sh scripts/verify-programs.sh",
  },
  {
    key: "governance", name: "Governance (Lean)", role: "PERC's decision-market governance written in Lean: per-side pools, burned trade fees, reference-market rebasing, decision and payout.",
    address: PERC_DEPLOYMENT_GOVERNANCE.address, codeAccount: PERC_DEPLOYMENT_GOVERNANCE.codeAccount,
    sha256: PERC_DEPLOYMENT_GOVERNANCE.sha256, bytes: PERC_DEPLOYMENT_GOVERNANCE.bytes, upgradeAuthority: PERC_DEPLOYMENT_GOVERNANCE.upgradeAuthority,
    origin: "PERC's own code",
    source: { repository: PERC_REPO, revision: "9b7c8e383053b9a9a1ded599d49e70f1345cbbe0", target: "programs/perc-governance/onchain (PercChain.Pools.dispatch)", build: "bash programs/perc-governance/scripts/build-onchain.sh /tmp/perc-gov" },
    deployedAt: "2026-12-29", use: "experimental", summary: "Experimental; one USDC realm open, no proposal yet",
    status: "Live since 29 Dec 2026: upgraded to the pool-priced version, byte-matched, and opened with PERC's first mainnet USDC realm (9FzN…ATtJ) on /governance. No proposal has been opened in it. Unreviewed. Prices come from per-side pools with burned buy fees; ops 0 and 29 have account proofs and ops 21, 24, 25, 26 and 30 each pass read-bounds alone, while the whole program has no read-bounds certificate at this toolkit commit. PERC's deploy wallet can still replace it.",
    verify: "sh scripts/verify-programs.sh",
  },
  {
    key: "farm", name: "Farms", role: "Holds staked PERC for a reward round and pays each staker's share; every stake, exit, refund and new round is signed by the visitor's own wallet.",
    address: PERC_DEPLOYMENT_FARM.address, codeAccount: PERC_DEPLOYMENT_FARM.codeAccount,
    sha256: PERC_DEPLOYMENT_FARM.sha256, bytes: PERC_DEPLOYMENT_FARM.bytes, upgradeAuthority: PERC_DEPLOYMENT_FARM.upgradeAuthority,
    origin: "PERC's own code",
    source: { repository: PERC_REPO, revision: "9b7c8e383053b9a9a1ded599d49e70f1345cbbe0", target: "programs/perc-farm-solana", build: "sh scripts/build-perc-farm-sbf.sh" },
    deployedAt: "2026-12-28", use: "experimental", summary: "Experimental",
    status: "Live on /farms since 28 Dec 2026. Unreviewed. The site holds no farm key and opens no round itself; rounds, stakes and balances are read from Solana. PERC's deploy wallet can still replace it.",
    verify: "sh scripts/verify-programs.sh",
  },
  {
    key: "vault-patched", name: "Trading vault (patched)", role: "Its author's patched version of the trading vault: the same shared pool, with his three fixes around pausing a pool while withdrawals wait.",
    address: PERC_DEPLOYMENT_VAULT_PATCHED.address, codeAccount: PERC_DEPLOYMENT_VAULT_PATCHED.codeAccount,
    sha256: PERC_DEPLOYMENT_VAULT_PATCHED.sha256, bytes: PERC_DEPLOYMENT_VAULT_PATCHED.bytes, upgradeAuthority: PERC_DEPLOYMENT_VAULT_PATCHED.upgradeAuthority,
    origin: "upstream engine, deployed unchanged",
    source: { repository: PERC_ENGINE_SOURCE.repository, revision: "5dc01fcbe5c19e0016ae529cfa8b33c9ddaf4706", target: "Percolator.PercolatorVault" },
    deployedAt: "2026-12-28", use: "experimental", summary: "Experimental; one vault, 10 USDC cap",
    status: "Deployed and byte-matched. First vault open since 29 Dec 2026 behind one SOL 10x market, deposits capped at 10 USDC, with wallet-signed deposits and withdrawals on /shared-vault. Unreviewed. Its author left one gap open in it himself and removed the vault from his repository the next day; the engine's stale-price defect is not fixed by it; the read-bounds check gave no certificate. PERC's deploy wallet can still replace it.",
    verify: "sh scripts/verify-programs.sh",
  },
  {
    key: "metric", name: "Metric feeds", role: "Holds a number that is not a coin price (holders, volume, trader result) for a market; each feed's terms are fixed in its address and one post can move it only by a bounded step.",
    address: PERC_DEPLOYMENT_METRIC.address, codeAccount: PERC_DEPLOYMENT_METRIC.codeAccount,
    sha256: PERC_DEPLOYMENT_METRIC.sha256, bytes: PERC_DEPLOYMENT_METRIC.bytes, upgradeAuthority: PERC_DEPLOYMENT_METRIC.upgradeAuthority,
    origin: "PERC's own code",
    source: { repository: PERC_REPO, revision: "9b7c8e383053b9a9a1ded599d49e70f1345cbbe0", target: "programs/perc-metric", build: "sh scripts/build-perc-metric-sbf.sh" },
    deployedAt: "2026-12-28", use: "experimental", summary: "Experimental; three markets",
    status: "Live since 29 Dec 2026: three feeds (PERC holders, 24-hour volume, trader result), each pricing one market with a pool of one USDC. Unreviewed. One key the site holds decides every number inside each feed's limits, so it is not an independent oracle and the program cannot check a number; a number moves only when someone posts and can lag. PERC's deploy wallet can still replace it.",
    verify: "sh scripts/verify-programs.sh",
  },
] as const;

/**
 * What the deployed programs refuse on chain. A visitor who builds their own transaction is still bound by these.
 */
export const PERC_PROGRAM_ENFORCED = [
  "A market's parameters are checked when it is created: opening margin above maintenance margin, the price step within limits, five price steps plus the liquidation fee inside the maintenance margin, the trade fee at or below 10%, and the size limit in range.",
  "A market refuses an order while its price account is older than the staleness limit fixed at its creation.",
  "A market's trade fees can only ever be paid to the wallet fixed when the market was created.",
  "A market's pool belongs to its launcher; only that launcher can fund it or withdraw what is not backing a position.",
  "The three engine programs, the first vault and the coin price accounts cannot be replaced: none has an upgrade authority. Governance, the farm, the patched vault and the metric feeds can still be replaced by PERC's deploy wallet.",
  "The vault program refuses a deposit still inside its lockup, a deposit past its limit, a withdrawal that would leave too much of the vault backing open positions, and a market that is not on its own list.",
] as const;

/**
 * What only the website applies, before it builds a transaction. These are conveniences and guardrails, not locks on
 * Solana: anyone can build the same instruction themselves and bypass them.
 */
export const PERC_SITE_ENFORCED = [
  "The leverage a launcher may pick (2, 5, 10, 20, 100) and the pool sizes on offer. 500x was withdrawn because no order filled at it when measured.",
  "A launch is refused when its starting price falls inside the engine's stale-price band, where a price update can succeed without moving the price.",
  "Launches and orders wait while a Pyth feed is older than two minutes, which is stricter than the engine's own limit.",
  "Limit, stop and take-profit orders are triggers the site checks about every five minutes. They are not orders resting on Solana and they are not instant.",
  "The liquidation runner, the burn runner, the price poster and PERC account wallets are keys the site holds. Their rules are code on a server, not locks on Solana.",
  "A market is listed on the site only after it has been read back from the chain.",
  "A coin market is priced from PERC's own price account, written only by the site's poster key.",
  "A number market (holders, volume, trader result) is priced by a number PERC's server computes and its metric poster key writes; the program bounds each move and stores the hash of the published reading, and only PERC's deploy wallet's markets on these feeds are listed.",
  "A market backed by a shared vault is listed only by PERC's own script, after the vault, its pool and the stale-price margin were read from the chain.",
] as const;

/** Defects the deployed programs still carry. They cannot be patched in place. */
export const PERC_KNOWN_DEFECTS = [
  {
    id: "stale-price-band",
    title: "A cheap market's price can stand still while counting as fresh",
    upstreamIssue: "aeyakovenko/percolator-lean#405",
    fixedUpstreamBy: "ce7c2e34",
    fixedUpstreamAfterPercRevision: true,
    patchableInPlace: false,
    rule: "One price update may move the market price by at most floor(price x step / 10000) units of a millionth of a dollar, with the step halved one slot after the previous update. Below 10000/step units the price can never move; below 20000/step units one update per slot can hold it still.",
    measuredAt: "2026-12-28",
    reproduction: "programs/pumpfolio-perps/trading/rehearse-stale-price.ts",
    mainnetCheck: "Every market account of the core program was read on 28 Dec 2026: two markets, both SOL at 10x, about 148,000 times above the upper band, neither affected.",
    siteResponse: "percStalePriceProblem refuses a launch whose starting price falls inside the band, so no new market can be created there from this site.",
    stillOpen: "A market launched above the band can fall into it, and someone building their own transaction can still create one there.",
  },
] as const;

/** The whole manifest, in the shape `docs/perc-deployment.json` is written in. */
export function percDeploymentManifest() {
  return {
    schema: PERC_DEPLOYMENT_SCHEMA,
    project: { name: "PERC", site: "https://solanapercolator.com", repository: PERC_REPO },
    network: {
      id: PERC_NET.id, name: PERC_NET.name, real: PERC_NET.real,
      genesisHash: PERC_MAINNET_GENESIS, readRpc: PERC_MAINNET_READ_RPC,
      explorer: (address: string) => percExplorer(PERC_NET.id, address),
      deployer: PERC_MAINNET_DEPLOYER,
    },
    marginCoins: PERC_MARGINS.map((m) => ({ mint: m.coin, name: m.name, freezable: m.freezable, poolSizes: m.poolSizes.map(String) })),
    engineSource: PERC_ENGINE_SOURCE,
    programs: PERC_DEPLOYED_PROGRAMS,
    protections: { programEnforced: PERC_PROGRAM_ENFORCED, siteEnforced: PERC_SITE_ENFORCED },
    knownDefects: PERC_KNOWN_DEFECTS,
    notEstablished: [
      "That anyone outside PERC has repeated the engine rebuild.",
      "That the engine is safe: no independent security review has been done.",
      "That the whole system is formally verified: the Lean theorems cover written models and parts of the governance program's Lean source, not the compiled programs as they run on Solana.",
      "That anyone has endorsed PERC.",
    ],
  } as const;
}
