#!/usr/bin/env node
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { estimateFreeTierUsage, formatCostEstimate } from "../src/cost.js";

const execFileAsync = promisify(execFile);
const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "mitre-attack-full-enterprise-"));
const stixDir = path.join(tmpDir, "stix");
const stixPath = path.join(stixDir, "enterprise-attack.json");
const seedPath = path.join(tmpDir, "enterprise-seed.sql");
const dbPath = path.join(tmpDir, "enterprise.db");

async function main() {
  await execFileAsync("node", ["worker/scripts/fetch-stix.mjs", "enterprise", stixDir], {
    maxBuffer: 1024 * 1024,
  });
  await execFileAsync(
    "node",
    ["worker/scripts/import-stix.mjs", "enterprise", stixPath, seedPath],
    { maxBuffer: 1024 * 1024 },
  );
  await execFileAsync("sqlite3", [dbPath, ".read worker/schema.sql"], {
    maxBuffer: 1024 * 1024,
  });
  await execFileAsync("sqlite3", [dbPath, `.read ${seedPath}`], {
    maxBuffer: 1024 * 1024,
  });

  const [{ stdout: countOutput }, { stdout: powershellOutput }] = await Promise.all([
    execFileAsync("sqlite3", [
      dbPath,
      "SELECT COUNT(*) || ',' || (SELECT COUNT(*) FROM relationships) FROM objects;",
    ]),
    execFileAsync("sqlite3", [
      dbPath,
      "SELECT name FROM objects WHERE domain = 'enterprise' AND attack_id = 'T1059.001' LIMIT 1;",
    ]),
  ]);

  const [objectCount, relationshipCount] = countOutput
    .trim()
    .split(",")
    .map((value) => Number.parseInt(value, 10));
  const stixStat = await fs.stat(stixPath);
  const seedStat = await fs.stat(seedPath);
  const estimate = estimateFreeTierUsage({
    d1RowsWrittenPerDay: objectCount + relationshipCount,
    d1StorageBytes: seedStat.size,
    r2StorageBytesMonth: stixStat.size,
    r2ClassAOpsMonth: 1,
  });

  if (!powershellOutput.includes("PowerShell")) {
    throw new Error(`Expected enterprise T1059.001 PowerShell, got: ${powershellOutput}`);
  }
  if (objectCount <= 1_000 || relationshipCount <= 1_000) {
    throw new Error(`Unexpectedly small enterprise import: objects=${objectCount} relationships=${relationshipCount}`);
  }

  console.log(`full-enterprise-smoke: objects=${objectCount} relationships=${relationshipCount}`);
  console.log(`full-enterprise-smoke: stixBytes=${stixStat.size} seedBytes=${seedStat.size}`);
  console.log(formatCostEstimate(estimate));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
