import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { loadFixture, loadStore } from "./helpers.mjs";
import { MemoryAttackStore } from "../worker/src/store.js";
import { importStixBundle } from "../worker/src/stix.js";

const execFileAsync = promisify(execFile);

test("imports enterprise objects and relationships into the store", async () => {
  const store = new MemoryAttackStore();
  const result = await importStixBundle(
    store,
    "enterprise",
    await loadFixture("enterprise-attack.json"),
  );

  assert.deepEqual(result, {
    domain: "enterprise",
    objectCount: 5,
    relationshipCount: 4,
  });

  const group = await store.findObjectByAttackId("enterprise", "G0001", "intrusion-set");
  assert.equal(group.name, "Alpha Group");
  assert.deepEqual(group.aliases, ["Alpha", "Example Alpha"]);
});

test("imports mobile and ICS fixtures through the shared schema path", async () => {
  const { store, imports } = await loadStore([
    ["mobile", "mobile-attack.json"],
    ["ics", "ics-attack.json"],
  ]);

  assert.deepEqual(imports.map((item) => item.domain), ["mobile", "ics"]);
  assert.equal(
    (await store.findObjectByAttackId("mobile", "T1513", "attack-pattern")).name,
    "Screen Capture",
  );
  assert.equal(
    (await store.findObjectByAttackId("ics", "T0813", "attack-pattern")).name,
    "Denial of Control",
  );
});

test("CLI importer emits D1-compatible SQL for fixture data", async () => {
  const { stdout } = await execFileAsync("node", [
    "worker/scripts/import-stix.mjs",
    "enterprise",
    "tests/fixtures/enterprise-attack.json",
  ]);

  assert.match(stdout, /domain=enterprise objects=5 relationships=4/);
  assert.match(stdout, /INSERT OR REPLACE INTO objects/);
  assert.match(stdout, /INSERT OR REPLACE INTO relationships/);
  assert.match(stdout, /Alpha Group/);
  assert.match(stdout, /'\{\}'/);
  assert.doesNotMatch(stdout, /"external_references"/);
});

test("CLI importer can include raw JSON only when explicitly requested", async () => {
  const { stdout } = await execFileAsync("node", [
    "worker/scripts/import-stix.mjs",
    "enterprise",
    "tests/fixtures/enterprise-attack.json",
    "--include-raw-json",
  ]);

  assert.match(stdout, /"external_references"/);
});

test("schema and importer SQL load into SQLite-compatible D1 storage", async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "attack-d1-"));
  const dbPath = path.join(tempDir, "attack.db");
  const seedPath = path.join(tempDir, "seed.sql");
  const schemaPath = "worker/schema.sql";

  await execFileAsync("node", [
    "worker/scripts/import-stix.mjs",
    "enterprise",
    "tests/fixtures/enterprise-attack.json",
    seedPath,
  ]);
  await execFileAsync("sqlite3", [dbPath, `.read ${schemaPath}`]);
  await execFileAsync("sqlite3", [dbPath, `.read ${seedPath}`]);
  const { stdout } = await execFileAsync("sqlite3", [
    dbPath,
    "SELECT name FROM objects WHERE domain = 'enterprise' AND attack_id = 'G0001';",
  ]);

  assert.equal(stdout.trim(), "Alpha Group");
});
