import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";

test("D1 schema defines lookup indexes required to protect free-tier row reads", async () => {
  const schema = await fs.readFile("worker/schema.sql", "utf8");

  for (const indexName of [
    "idx_objects_domain_attack_id",
    "idx_objects_domain_type_name",
    "idx_objects_domain_type",
    "idx_relationships_domain_source",
    "idx_relationships_domain_target",
    "idx_relationships_domain_type_source",
    "idx_relationships_domain_type_target",
  ]) {
    assert.match(schema, new RegExp(`CREATE INDEX IF NOT EXISTS ${indexName}`));
  }
});

test("wrangler bindings declare D1 and R2 storage primitives", async () => {
  const config = await fs.readFile("worker/wrangler.toml.example", "utf8");

  assert.match(config, /binding = "ATTACK_DB"/);
  assert.match(config, /binding = "STIX_SNAPSHOTS"/);
  assert.match(config, /compatibility_date = "2026-06-07"/);
  assert.match(config, /database_id = "replace-with-cloudflare-d1-database-id"/);
});

test("worker build script uses Wrangler dry-run and tmp config paths", async () => {
  const manifest = JSON.parse(await fs.readFile("package.json", "utf8"));
  const script = manifest.scripts["build:worker"];
  const setupScript = manifest.scripts["setup:wrangler"];

  assert.equal(setupScript, "cp -n worker/wrangler.toml.example worker/wrangler.toml");
  assert.match(script, /wrangler deploy --dry-run/);
  assert.match(script, /XDG_CONFIG_HOME=\/tmp\/mitre-attack-wrangler-config/);
  assert.match(script, /WRANGLER_SEND_METRICS=false/);
});

test("local worker smoke script uses local-only Wrangler commands", async () => {
  const manifest = JSON.parse(await fs.readFile("package.json", "utf8"));
  const script = manifest.scripts["smoke:local-worker"];
  const smoke = await fs.readFile("worker/scripts/smoke-local-worker.mjs", "utf8");

  assert.equal(script, "node worker/scripts/smoke-local-worker.mjs");
  assert.match(smoke, /wrangler",\s*"d1",\s*"execute"/);
  assert.match(smoke, /"--local"/);
  assert.match(smoke, /wrangler",\s*"dev",\s*"--local"/);
  assert.match(smoke, /"AUTH_TOKEN:local-smoke-token"/);
  assert.doesNotMatch(smoke, /"--remote"/);
  assert.doesNotMatch(smoke, /wrangler",\s*"deploy"/);
});

test("full enterprise smoke script validates real snapshot import locally", async () => {
  const manifest = JSON.parse(await fs.readFile("package.json", "utf8"));
  const script = manifest.scripts["smoke:full-enterprise"];
  const smoke = await fs.readFile("worker/scripts/smoke-full-enterprise.mjs", "utf8");

  assert.equal(script, "node worker/scripts/smoke-full-enterprise.mjs");
  assert.match(smoke, /fetch-stix\.mjs",\s*"enterprise"/);
  assert.match(smoke, /import-stix\.mjs",\s*"enterprise"/);
  assert.match(smoke, /SELECT name FROM objects WHERE domain = 'enterprise' AND attack_id = 'T1059\.001'/);
  assert.doesNotMatch(smoke, /wrangler",\s*"deploy"/);
  assert.doesNotMatch(smoke, /"--remote"/);
});

test("remote worker smoke script reads .env without printing secrets", async () => {
  const manifest = JSON.parse(await fs.readFile("package.json", "utf8"));
  const script = manifest.scripts["smoke:remote-worker"];
  const smoke = await fs.readFile("worker/scripts/smoke-remote-worker.mjs", "utf8");

  assert.equal(script, "node worker/scripts/smoke-remote-worker.mjs");
  assert.match(smoke, /readDotEnv\("\.env"\)/);
  assert.match(smoke, /WORKER_URL is required/);
  assert.match(smoke, /AUTH_TOKEN is required/);
  assert.match(smoke, /tools\/list/);
  assert.match(smoke, /get_object_by_attack_id/);
  assert.match(smoke, /T1059\.001/);
  assert.doesNotMatch(smoke, /console\.log\(.*authToken/);
});
