// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PERC_FEED_PROGRAM } from "@/lib/perc-meme";
import { PERC_VAULT_PROGRAM, PERC_VAULT_PROGRAM_BYTES, PERC_VAULT_PROGRAM_SHA256 } from "@/lib/perc-vault-tx";
import { PERC_MAINNET_PROGRAMS } from "@/lib/perc-mainnet";
import { PERC_DEPLOYED_PROGRAMS, PERC_DEPLOYMENT_FEED, PERC_DEPLOYMENT_VAULT, PERC_DEPLOYMENT_SCHEMA, PERC_ENGINE_SOURCE, PERC_FEED_SOURCE_REVISION, PERC_KNOWN_DEFECTS, PERC_PROGRAM_ENFORCED, PERC_SITE_ENFORCED, percDeploymentManifest } from "@/lib/perc-deployment";
import { PERC_REPO } from "@/lib/perc-registry";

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

  it("says which programs cannot be replaced, names the one that can, and gives a way to check each", () => {
    expect(PERC_DEPLOYED_PROGRAMS).toHaveLength(8);
    for (const p of PERC_DEPLOYED_PROGRAMS) {
      if (p.key === "vault-patched" || p.key === "metric") { expect(p.upgradeAuthority).toBe("7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB"); expect(p.status).toMatch(p.key === "metric" ? /not an independent oracle/ : /wallet-signed deposits/); expect(p.status).toMatch(/Unreviewed/); expect(p.status).toMatch(/can still replace/); }
      else if (p.key === "governance") { expect(p.upgradeAuthority).toBe("7N3vDnw98VKKCjzp5ADfC4onaifweK26vujGsECqqiZB"); expect(p.status).toMatch(/\/governance/); expect(p.status).toMatch(/Unreviewed/); expect(p.status).toMatch(/can still replace/); }
      else expect(p.upgradeAuthority).toBeNull();
      expect(p.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(p.bytes).toBeGreaterThan(0);
      expect(p.verify.length).toBeGreaterThan(0);
      expect(p.codeAccount.split("").length).toBeGreaterThan(30);
    }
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

  it("writes a JSON file a machine can read back", () => {
    const text = JSON.stringify(manifest);
    expect(JSON.parse(text).programs).toHaveLength(8);
    expect(JSON.parse(text).marginCoins.length).toBeGreaterThan(0);
  });
});
