// @vitest-environment node
import { describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PERC_FARM_DEPLOY } from "@/lib/perc-farm-chain";
import { PERC_GOV_PROGRAM } from "@/lib/perc-governance";
import { PERC_METRIC_PROGRAM } from "@/lib/perc-metric";
import { PERC_FEED_PROGRAM } from "@/lib/perc-meme";
import { PERC_VAULT_PATCHED, PERC_VAULT_PROGRAM, PERC_VAULT_PROGRAM_BYTES, PERC_VAULT_PROGRAM_SHA256 } from "@/lib/perc-vault-tx";
import { PERC_MAINNET_PROGRAMS } from "@/lib/perc-mainnet";
import { PERC_CLOSED_PROGRAMS, PERC_DEPLOYED_PROGRAMS, PERC_DEPLOYMENT_FARM, PERC_DEPLOYMENT_FEED, PERC_DEPLOYMENT_VAULT, PERC_DEPLOYMENT_SCHEMA, PERC_ENGINE_SOURCE, PERC_FEED_SOURCE_REVISION, PERC_KNOWN_DEFECTS, PERC_PROGRAM_ENFORCED, PERC_SITE_ENFORCED, percDeploymentManifest } from "@/lib/perc-deployment";
import { PERC_REPO } from "@/lib/perc-registry";

const PERC_DEPLOYMENT_VAULT_PATCHED_SHA = PERC_DEPLOYED_PROGRAMS.find((p) => p.key === "vault-patched")?.sha256;

describe("PERC deployment manifest", () => {
  const manifest = percDeploymentManifest();

  it("names its schema and the project", () => {
    expect(manifest.schema).toBe(PERC_DEPLOYMENT_SCHEMA);
    expect(manifest.project.site).toBe("https://solanapercolator.com");
    expect(manifest.network.genesisHash).toBe("5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d");
  });

  it("lists the three engine programs with the addresses and fingerprints the site deploys", () => {
    for (const key of ["core", "adapter", "matcher"] as const) {
      const found = PERC_DEPLOYED_PROGRAMS.find((p) => p.key === key);
      expect(found?.address).toBe(PERC_MAINNET_PROGRAMS[key].address);
      expect(found?.sha256).toBe(PERC_MAINNET_PROGRAMS[key].elf);
      expect(found?.origin).toBe("upstream engine, deployed unchanged");
      expect(found?.source?.revision).toBe(PERC_ENGINE_SOURCE.revision);
    }
  });

  it("keeps the vault entry equal to the vault builder's own constants", () => {
    expect(PERC_DEPLOYMENT_VAULT.address).toBe(PERC_VAULT_PROGRAM);
    expect(PERC_DEPLOYMENT_VAULT.sha256).toBe(PERC_VAULT_PROGRAM_SHA256);
    expect(PERC_DEPLOYMENT_VAULT.bytes).toBe(PERC_VAULT_PROGRAM_BYTES);
    expect(PERC_DEPLOYED_PROGRAMS.find((p) => p.key === "vault")?.status).toContain("unused");
  });

  it("keeps the price-account entry equal to the coin-market constant", () => {
    expect(PERC_DEPLOYMENT_FEED.address).toBe(PERC_FEED_PROGRAM);
    expect(PERC_DEPLOYED_PROGRAMS.find((p) => p.key === "feed")?.origin).toBe("PERC's own code");
  });

  // Every program address the app itself uses, each taken from the module that uses it. A program added to the app
  // and not to this list fails the "nothing else under a program name" check in the module's own tests; a program in
  // this list and not in the manifest fails here. No count is written down anywhere.
  const IN_APP: Record<string, string> = {
    core: PERC_MAINNET_PROGRAMS.core.address, adapter: PERC_MAINNET_PROGRAMS.adapter.address, matcher: PERC_MAINNET_PROGRAMS.matcher.address,
    vault: PERC_VAULT_PROGRAM, "vault-patched": PERC_VAULT_PATCHED.program, feed: PERC_FEED_PROGRAM,
    metric: String(PERC_METRIC_PROGRAM),
  };

  it("lists exactly the programs the app uses: none missing, none extra, none twice", () => {
    const listed = Object.fromEntries(PERC_DEPLOYED_PROGRAMS.map((p) => [p.key, p.address]));
    expect(listed).toEqual(IN_APP);
    expect(new Set(PERC_DEPLOYED_PROGRAMS.map((p) => p.key)).size).toBe(PERC_DEPLOYED_PROGRAMS.length);
    expect(new Set(PERC_DEPLOYED_PROGRAMS.map((p) => p.address)).size).toBe(PERC_DEPLOYED_PROGRAMS.length);
    expect(new Set(PERC_DEPLOYED_PROGRAMS.map((p) => p.codeAccount)).size).toBe(PERC_DEPLOYED_PROGRAMS.length);
  });

  it("lists the closed programs apart: each with its source and record, none of them among the running ones", () => {
    expect(Object.fromEntries(PERC_CLOSED_PROGRAMS.map((p) => [p.key, p.address]))).toEqual({ governance: PERC_GOV_PROGRAM, farm: PERC_FARM_DEPLOY.program });
    expect(manifest.closedPrograms).toBe(PERC_CLOSED_PROGRAMS);
    for (const p of PERC_CLOSED_PROGRAMS) {
      expect(PERC_DEPLOYED_PROGRAMS.some((d) => d.key === p.key || d.address === p.address || d.codeAccount === p.codeAccount), p.key).toBe(false);
      expect(p.status, p.key).toMatch(/^Closed for good\./);
      expect(p.sha256).toMatch(/^[0-9a-f]{64}$/); expect(p.bytes).toBeGreaterThan(0);
      expect(p.source!.repository).toBe(PERC_REPO); expect(p.source!.build!.length).toBeGreaterThan(0);
      expect(p).not.toHaveProperty("upgradeAuthority"); expect(p).not.toHaveProperty("use");
    }
  });

  it("keeps the farm entry equal to the farm reader's own constants", () => {
    expect(PERC_DEPLOYMENT_FARM.address).toBe(PERC_FARM_DEPLOY.program);
    expect(PERC_DEPLOYMENT_FARM.codeAccount).toBe(PERC_FARM_DEPLOY.programData);
    expect(PERC_DEPLOYMENT_FARM.sha256).toBe(PERC_FARM_DEPLOY.sha256);
    expect(PERC_DEPLOYMENT_FARM.bytes).toBe(PERC_FARM_DEPLOY.bytes);
    expect(PERC_DEPLOYMENT_FARM.upgradeAuthority).toBe(PERC_FARM_DEPLOY.upgradeAuthority);
    expect(PERC_DEPLOYMENT_VAULT_PATCHED_SHA).toBe(PERC_VAULT_PATCHED.sha256);
  });

  it("says for every program whether it can be replaced and how it is used, and gives a way to check each", () => {
    const deployer = manifest.network.deployer;
    for (const p of PERC_DEPLOYED_PROGRAMS) {
      // A program is either fixed for good or replaceable by PERC's one deploy wallet, and its status says which.
      if (p.upgradeAuthority === null) expect(p.status, p.key).not.toMatch(/can still replace/);
      else { expect(p.upgradeAuthority, p.key).toBe(deployer); expect(p.status, p.key).toMatch(/can still replace/); expect(p.status, p.key).toMatch(/Unreviewed/); }
      // The one-word use and the sentence beside it may not disagree.
      if (p.use === "unused") expect(p.status, p.key).toMatch(/unused/);
      else expect(p.status, p.key).not.toMatch(/\bunused\b|no vault (is|has been) open|no realm is open|takes no deposits/i);
      expect(p.summary.length, p.key).toBeGreaterThan(0);
      expect(p.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(p.bytes).toBeGreaterThan(0);
      expect(p.verify).toBe("sh scripts/verify-programs.sh");
      expect(p.codeAccount.split("").length).toBeGreaterThan(30);
    }
    expect(PERC_DEPLOYED_PROGRAMS.find((p) => p.key === "vault-patched")?.status).toMatch(/wallet-signed deposits/);
    expect(PERC_DEPLOYED_PROGRAMS.find((p) => p.key === "metric")?.status).toMatch(/not an independent oracle/);
    // The sentence about replaceable programs names every replaceable program and no fixed one.
    const sentence = PERC_PROGRAM_ENFORCED.find((r) => r.includes("upgrade authority"))!;
    expect(sentence).toMatch(/The patched vault and the metric feeds can still be replaced/); expect(sentence).not.toMatch(/governance|farm/i);
    expect(PERC_DEPLOYED_PROGRAMS.filter((p) => p.upgradeAuthority !== null).map((p) => p.key).sort()).toEqual(["metric", "vault-patched"]);
  });

  it("keeps what the programs enforce apart from what only the website enforces", () => {
    expect(PERC_PROGRAM_ENFORCED.length).toBeGreaterThan(3);
    expect(PERC_SITE_ENFORCED.length).toBeGreaterThan(3);
    const site = new Set<string>(PERC_SITE_ENFORCED);
    for (const rule of PERC_PROGRAM_ENFORCED) expect(site.has(rule)).toBe(false);
    expect(PERC_SITE_ENFORCED.join(" ")).toContain("stale-price band");
  });

  it("gives every deployed program a source that can be rebuilt, and no program is left unexplained", () => {
    for (const p of PERC_DEPLOYED_PROGRAMS) {
      expect(p.source, `no source for ${p.key}`).not.toBeNull();
      expect(p.source!.repository).toMatch(/^https:\/\/github\.com\//);
      expect(p.source!.target.length).toBeGreaterThan(0);
    }
    // The price-account program is PERC's own: its source and the command that rebuilds it are published with it.
    const feed = PERC_DEPLOYED_PROGRAMS.find((p) => p.key === "feed")!;
    expect(feed.source!.repository).toBe(PERC_REPO);
    expect(feed.source!.target).toBe("programs/perc-feed");
    expect(feed.source!.build).toContain("cargo-build-sbf");
  });

  it("names the real public commit that carries the price-account source, not a placeholder", () => {
    expect(PERC_FEED_SOURCE_REVISION).toMatch(/^[0-9a-f]{40}$/);
    expect(PERC_FEED_SOURCE_REVISION).not.toMatch(/^0+$/);
  });

  it("records the stale-price defect the deployed programs still carry", () => {
    const defect = PERC_KNOWN_DEFECTS.find((d) => d.id === "stale-price-band");
    expect(defect?.patchableInPlace).toBe(false);
    expect(defect?.fixedUpstreamAfterPercRevision).toBe(true);
    expect(defect?.reproduction).toContain("rehearse-stale-price.ts");
    expect(manifest.notEstablished.join(" ")).toContain("no independent security review");
  });

  it("is the file on disk: docs/perc-deployment.json is this manifest, not an older one", () => {
    const onDisk = JSON.parse(readFileSync(join(process.cwd(), "docs/perc-deployment.json"), "utf8"));
    // Regenerate with `bun scripts/perc-deployment/manifest.ts` when this fails.
    expect(onDisk).toEqual(JSON.parse(JSON.stringify(manifest)));
    expect(onDisk.programs.map((p: { key: string }) => p.key)).toEqual(PERC_DEPLOYED_PROGRAMS.map((p) => p.key));
    expect(onDisk.marginCoins.length).toBeGreaterThan(0);
  });
});

/**
 * The verify script against a stand-in RPC on this machine. It must read its list from the manifest, and it must tell
 * a confirmed mismatch (exit 1) from an RPC that could not be read (exit 2): CI treats the two differently.
 */
describe("scripts/verify-programs.sh", () => {
  const script = readFileSync(join(process.cwd(), "scripts/verify-programs.sh"), "utf8");
  const LOADER = "BPFLoaderUpgradeab1e11111111111111111111111", GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
  const code = (fill: number, length: number) => Buffer.alloc(length, fill);
  const fixed = { key: "fixed", address: "Prog1111111111111111111111111111111111111111", codeAccount: "Code1111111111111111111111111111111111111111", upgradeAuthority: null as string | null, body: code(7, 300) };
  const open = { key: "open", address: "Prog2222222222222222222222222222222222222222", codeAccount: "Code2222222222222222222222222222222222222222", upgradeAuthority: "Auth1111111111111111111111111111111111111111" as string | null, body: code(9, 500) };
  const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
  const manifestFor = (programs: (typeof fixed)[], closed: (typeof fixed)[] = []) => {
    const dir = mkdtempSync(join(tmpdir(), "perc-verify-")), path = join(dir, "manifest.json");
    writeFileSync(path, JSON.stringify({ network: { genesisHash: GENESIS }, programs: programs.map((p) => ({ key: p.key, address: p.address, codeAccount: p.codeAccount, sha256: sha(p.body), bytes: p.body.length, upgradeAuthority: p.upgradeAuthority })), ...(closed.length ? { closedPrograms: closed.map((p) => ({ key: p.key, address: p.address, codeAccount: p.codeAccount })) } : {}) }));
    return path;
  };
  /** A stand-in RPC serving `onChain`; `down` names a code account whose reads answer an RPC error. */
  const run = async (listed: (typeof fixed)[], onChain: (typeof fixed)[], down: string | null = null, closed: (typeof fixed)[] = []) => {
    const server = createServer((req, res) => {
      let text = "";
      req.on("data", (c) => { text += c; });
      req.on("end", () => {
        const { method, params } = JSON.parse(text) as { method: string; params: [string, { encoding?: string; dataSlice?: unknown }] };
        const answer = (result: unknown) => res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
        if (method === "getGenesisHash") return answer(GENESIS);
        const [address, options] = params;
        if (address === down) return res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: 429, message: "Too many requests" } }));
        const program = onChain.find((p) => p.address === address), held = onChain.find((p) => p.codeAccount === address);
        if (program) return answer({ value: { owner: LOADER, executable: true, data: { parsed: { info: { programData: program.codeAccount } } } } });
        if (held && options.encoding === "base64") { const head = Buffer.alloc(45); head[12] = held.upgradeAuthority ? 1 : 0; return answer({ value: { owner: LOADER, data: [Buffer.concat([head, held.body]).toString("base64"), "base64"] } }); }
        if (held) return answer({ value: { owner: LOADER, data: { parsed: { info: { authority: held.upgradeAuthority } } } } });
        return answer({ value: null });
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      return await new Promise<{ code: number; out: string }>((done) => execFile("sh", ["scripts/verify-programs.sh", url], { env: { ...process.env, PERC_MANIFEST: manifestFor(listed, closed) } }, (error, stdout) => done({ code: error ? Number(error.code) : 0, out: stdout })));
    } finally { server.close(); }
  };

  it("names no program itself: its list is the manifest", () => {
    expect(script).toContain("docs/perc-deployment.json");
    for (const p of [...PERC_DEPLOYED_PROGRAMS, ...PERC_CLOSED_PROGRAMS]) { expect(script).not.toContain(p.address); expect(script).not.toContain(p.sha256); }
    expect(script).not.toMatch(/\b(eight|nine|ten) programs\b/i);
  });

  it("exits 0 when every listed program is on chain as recorded", async () => {
    const got = await run([fixed, open], [fixed, open]);
    expect(got.out).toContain("All 2 programs match");
    expect(got.code).toBe(0);
  });

  it("exits 1, a confirmed mismatch, when the bytes on chain differ", async () => {
    const got = await run([fixed, open], [fixed, { ...open, body: code(1, 500) }]);
    expect(got.out).toMatch(/FAIL\s+open/);
    expect(got.out).toContain("MISMATCH: 1 of 2");
    expect(got.code).toBe(1);
  });

  it("takes empty room behind a program for what it is, and nothing else", async () => {
    const roomy = { ...open, body: Buffer.concat([open.body, Buffer.alloc(10_240)]) }, extra = { ...roomy, body: Buffer.from(roomy.body) };
    extra.body[extra.body.length - 1] = 1;
    const got = await run([fixed, open], [fixed, roomy]);
    expect(got.out).toContain("10240 bytes of empty room");
    expect(got.code).toBe(0);
    expect((await run([open], [extra])).code).toBe(1);
    expect((await run([open], [{ ...open, body: open.body.subarray(0, 400) }])).code).toBe(1);
  });

  it("exits 1 when a program recorded as fixed can be replaced, or its replacing wallet changed", async () => {
    expect((await run([fixed], [{ ...fixed, upgradeAuthority: "Auth9999999999999999999999999999999999999999" }])).code).toBe(1);
    expect((await run([open], [{ ...open, upgradeAuthority: "Auth9999999999999999999999999999999999999999" }])).code).toBe(1);
  });

  it("exits 1 when a listed program is missing from the chain: an answer, not an outage", async () => {
    expect((await run([fixed, open], [fixed])).code).toBe(1);
  });

  it("exits 2, not 1, when a program could not be read, and still reports the ones that match", async () => {
    const got = await run([fixed, open], [fixed, open], open.codeAccount);
    expect(got.out).toMatch(/ok\s+fixed/);
    expect(got.out).toMatch(/UNREAD open/);
    expect(got.out).toContain("connection problem, not a mismatch");
    expect(got.code).toBe(2);
  });

  it("exits 2 when the RPC is not reachable at all", async () => {
    const got = await new Promise<{ code: number; out: string }>((done) => execFile("sh", ["scripts/verify-programs.sh", "http://127.0.0.1:9"], { env: { ...process.env, PERC_MANIFEST: manifestFor([fixed]) } }, (error, stdout) => done({ code: error ? Number(error.code) : 0, out: stdout })));
    expect(got.out).toContain("UNREAD");
    expect(got.code).toBe(2);
  }, 30_000);

  it("exits 0 when a closed program has no code left, 1 when its code is still there, 2 when that could not be read", async () => {
    const gone = await run([fixed], [fixed], null, [open]);
    expect(gone.out).toMatch(/closed\s+open/); expect(gone.out).toContain("1 closed for good"); expect(gone.code).toBe(0);
    const still = await run([fixed], [fixed, open], null, [open]);
    expect(still.out).toMatch(/FAIL\s+open .*listed as closed/); expect(still.out).toContain("MISMATCH: 1 of 2"); expect(still.code).toBe(1);
    const unread = await run([fixed], [fixed], open.codeAccount, [open]);
    expect(unread.out).toMatch(/UNREAD open/); expect(unread.code).toBe(2);
  });

  it("lets a mismatch win over an outage in the same run", async () => {
    const got = await run([fixed, open], [{ ...fixed, body: code(2, 300) }, open], open.codeAccount);
    expect(got.code).toBe(1);
  });
});
