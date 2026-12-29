/**
 * Upstream tracker for the engine PERC deployed. Reads the public GitHub history of percolator-lean between the
 * revision PERC's mainnet programs were built from and the current head, and writes a machine-readable report plus
 * a readable one. It classifies commits by their titles only: it does not read diffs and does not judge whether a
 * change is a security fix that applies to PERC's bytes. It never builds, deploys or changes a program.
 *
 *   bun scripts/perc-upstream/track.ts            # writes docs/perc-upstream.json and docs/perc-upstream.md
 *   GITHUB_TOKEN=... bun scripts/perc-upstream/track.ts   # same, with a higher request limit
 */
import { writeFileSync } from "node:fs";

import { PERC_DEPLOYED_PROGRAMS, PERC_DEPLOYED_REVISION, PERC_DEPLOYED_REVISION_DATE, PERC_UPSTREAM_REPO as REPO, percUpstreamClassify as classify } from "../../src/lib/perc-upstream";
import { PERC_VAULT_PROGRAM } from "../../src/lib/perc-vault-tx";

type Program = { name: string; upstreamFile: string | null; address: string; sha256: string | null };
type Commit = { sha: string; date: string; title: string };
type Compare = { total_commits: number; commits: { sha: string; commit: { author: { date: string }; message: string } }[] };
const DEPLOYED: { revision: string; revisionDate: string; programs: Program[] } = {
  revision: PERC_DEPLOYED_REVISION, revisionDate: PERC_DEPLOYED_REVISION_DATE,
  programs: [...PERC_DEPLOYED_PROGRAMS, { name: "vault", upstreamFile: null, address: PERC_VAULT_PROGRAM, sha256: null }],
};

async function get(url: string): Promise<Compare> {
  const headers: Record<string, string> = { accept: "application/vnd.github+json", "user-agent": "perc-upstream-tracker" };
  const token = process.env["GITHUB_TOKEN"];
  if (token) headers["authorization"] = `Bearer ${token}`;
  const r = await fetch(url, { headers });
  if (!r.ok) throw new Error(`GitHub answered ${r.status} for ${url}`);
  return (await r.json()) as Compare;
}

async function main() {
  const commits: Commit[] = [];
  let total = 0, head: Compare["commits"][number] | null = null;
  for (let page = 1; page <= 40; page++) {
    const d = await get(`https://api.github.com/repos/${REPO}/compare/${DEPLOYED.revision}...main?per_page=250&page=${page}`);
    total = d.total_commits;
    if (!d.commits.length) break;
    for (const c of d.commits) commits.push({ sha: c.sha, date: c.commit.author.date, title: (c.commit.message.split("\n")[0] ?? "").slice(0, 200) });
    head = d.commits[d.commits.length - 1] ?? head;
    if (commits.length >= total) break;
  }
  if (!head || commits.length !== total) throw new Error(`Read ${commits.length} of ${total} commits; the report would be incomplete, so nothing was written.`);
  let upstreamPrograms: { file: string; sha256: string; size: number }[] | null = null;
  try { const got: unknown = await (await fetch(`https://raw.githubusercontent.com/${REPO}/${head.sha}/programs.json`)).json(); upstreamPrograms = Array.isArray(got) ? (got as { file: string; sha256: string; size: number }[]) : null; } catch { upstreamPrograms = null; }
  const byArea: Record<string, number> = {}, watch: (Commit & { area: string })[] = [];
  let touching = 0;
  for (const c of commits) {
    const k = classify(c.title);
    byArea[k.area] = (byArea[k.area] ?? 0) + 1;
    if (k.touchesDeployed) touching++;
    if (k.watch) watch.push({ ...c, area: k.area });
  }
  const programs = DEPLOYED.programs.map((p) => {
    const up = p.upstreamFile && upstreamPrograms ? upstreamPrograms.find((u) => u.file === p.upstreamFile) ?? null : null;
    return { ...p, upstreamHeadSha256: up?.sha256 ?? null, upstreamHeadSize: up?.size ?? null, sameBytesAsUpstreamHead: up && p.sha256 ? up.sha256 === p.sha256 : null };
  });
  const report = {
    generatedAt: new Date().toISOString(),
    upstream: REPO,
    deployedRevision: DEPLOYED.revision,
    deployedRevisionDate: DEPLOYED.revisionDate,
    upstreamHead: { sha: head.sha, date: head.commit.author.date },
    commitsBehind: total,
    commitsWithDeployedAreaTitle: touching,
    watchList: { rule: "Title names an area PERC's programs were built from and contains a fix-like word. Titles only; diffs not read.", count: watch.length, reviewedLineByLine: 0, commits: watch.reverse() },
    programs,
    commitsByArea: Object.fromEntries(Object.entries(byArea).sort((a, b) => b[1] - a[1])),
    limits: [
      "Classification uses commit titles only; a relevant change with an unrelated title is not flagged.",
      "No flagged commit has been reviewed against PERC's deployed bytes yet; the watch list is a reading list, not a list of confirmed vulnerabilities.",
      "PERC's mainnet programs have no upgrade key and cannot take any of these changes; a new deployment and migration would be a separate, authorized decision.",
    ],
  };
  writeFileSync("docs/perc-upstream.json", JSON.stringify(report, null, 2) + "\n");
  const top = Object.entries(report.commitsByArea).slice(0, 15).map(([a, n]) => `| ${a} | ${n} |`).join("\n");
  const rows = programs.map((p) => `| ${p.name} | \`${p.address}\` | ${p.sha256 ? `\`${p.sha256.slice(0, 16)}…\`` : "see vault test notes"} | ${p.upstreamHeadSha256 ? `\`${p.upstreamHeadSha256.slice(0, 16)}…\`` : "not in upstream head"} | ${p.sameBytesAsUpstreamHead === null ? "n/a" : p.sameBytesAsUpstreamHead ? "yes" : "no"} |`).join("\n");
  const list = report.watchList.commits.slice(0, 60).map((c) => `- \`${c.sha.slice(0, 8)}\` ${c.date.slice(0, 10)} — ${c.title.replace(/\|/g, "/")}`).join("\n");
  writeFileSync("docs/perc-upstream.md", `# Deployed engine versus upstream

Generated ${report.generatedAt} by \`scripts/perc-upstream/track.mjs\`. Machine-readable copy: \`docs/perc-upstream.json\`.

PERC's mainnet engine was built from \`${REPO}\` at \`${DEPLOYED.revision.slice(0, 8)}\` (${DEPLOYED.revisionDate}). The programs have no upgrade key, so they stay at that revision.

- Upstream head: \`${head.sha.slice(0, 8)}\` (${head.commit.author.date.slice(0, 10)}).
- **PERC's engine is ${total.toLocaleString("en-US")} commits behind upstream.**
- ${touching.toLocaleString("en-US")} of those commits have a title naming an area PERC's programs were built from.
- ${watch.length} of those also contain a fix-like word. The title list is not a review; what a diff review confirmed is in docs/perc-state.md.

## Programs

| Program | Mainnet address | Deployed SHA-256 | Upstream head SHA-256 | Same bytes |
| --- | --- | --- | --- | --- |
${rows}

The vault program is the 18 Dec 2026 PercolatorVault. Its author patched it on 22 Dec and removed it from the repository on 23 Dec. It is deployed, no vault is open on it, and it takes no deposits.

## What this does and does not say

1. It says how far the deployed source revision is from upstream and which upstream commits to read first.
2. It does not say that any listed commit is a vulnerability in PERC's programs. That needs each diff read against the deployed revision; that review has not been done.
3. It does not propose an upgrade. The deployed programs cannot be changed. A new deployment and a migration of markets would have to be designed, reviewed and explicitly authorized.

## Commits by title area (top 15)

| Area | Commits |
| --- | --- |
${top}

## Reading list: deployed-area commits with a fix-like title (newest first, first 60 of ${watch.length})

${list}

## Reproduce

\`\`\`
bun scripts/perc-upstream/track.ts
\`\`\`
`);
  console.log(JSON.stringify({ commitsBehind: total, touching, watch: watch.length, head: head.sha.slice(0, 8) }));
}
main().catch((e: Error) => { console.error(e.message); process.exit(1); });
