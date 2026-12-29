// Writes docs/perc-proof-coverage.md from the proof center's list.   bun scripts/perc-proofs/matrix.ts [--check]
import { readFileSync, writeFileSync } from "node:fs";
import { percProofMatrix } from "../../src/lib/perc-proof-matrix";

const path = "docs/perc-proof-coverage.md", text = percProofMatrix();
if (process.argv.includes("--check")) {
  if (readFileSync(path, "utf8") !== text) { console.error(`${path} is not current: run bun scripts/perc-proofs/matrix.ts`); process.exit(1); }
  console.log(`${path} is current`);
} else { writeFileSync(path, text); console.log(`wrote ${path}`); }
