/**
 * Writes `docs/perc-deployment.json` from `src/lib/perc-deployment.ts`, so the manifest a machine reads is the same
 * object the site's pages and API read. Run with `bun scripts/perc-deployment/manifest.ts` from the project root.
 */
import { writeFileSync } from "node:fs";
import { percDeploymentManifest } from "../../src/lib/perc-deployment";

const out = new URL("../../docs/perc-deployment.json", import.meta.url);
writeFileSync(out, `${JSON.stringify(percDeploymentManifest(), null, 2)}\n`);
console.log(`wrote ${out.pathname}`);
