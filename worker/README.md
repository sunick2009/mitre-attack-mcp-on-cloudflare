# Cloudflare Remote MCP Refactor

This directory contains the Cloudflare-first implementation of the MITRE ATT&CK
MCP server. The original Python stdio server remains in `src/mitre_attack_mcp`
as the legacy baseline.

## Architecture

- Worker endpoint: `POST /mcp`
- Auth: `Authorization: Bearer <AUTH_TOKEN>`
- Query storage: Cloudflare D1 binding `ATTACK_DB`
- STIX snapshots: Cloudflare R2 binding `STIX_SNAPSHOTS`
- Import path: `node worker/scripts/import-stix.mjs <domain> <input.json> [output.sql]`
- Snapshot download path: `npm run fetch:stix`

`worker/wrangler.toml` is a local deployment file and is ignored by git. Create
it from the tracked template:

```bash
npm run setup:wrangler
```

Then replace `replace-with-cloudflare-d1-database-id` with your D1 database id.

The first implementation intentionally keeps the query engine independent from
Cloudflare bindings. Tests run against an in-memory store, while production uses
the D1 adapter. This keeps TDD fast and gives the D1 SQL layer a narrow surface.

## Supported Tools

The initial Remote MCP implementation exposes 15 core tools:

- `get_object_by_attack_id`
- `get_object_by_stix_id`
- `get_objects_by_name`
- `get_objects_by_content`
- `get_stix_type`
- `get_attack_id`
- `get_name`
- `get_groups_by_alias`
- `get_techniques_used_by_group`
- `get_software_used_by_group`
- `get_groups_using_technique`
- `get_software_using_technique`
- `get_all_techniques`
- `get_all_groups`
- `generate_layer`

`enterprise`, `mobile`, and `ics` domains are accepted. The fixture test suite
proves import and lookup behavior for all three domains. The production rollout
should start with enterprise data, then add mobile and ICS snapshots after D1 row
read metrics are reviewed.

## Cost Position

The default design targets Cloudflare Free:

- Workers Free: 100,000 requests per day.
- D1 Free: 5 million rows read per day, 100,000 rows written per day, 5 GB total storage.
- R2 Free: 10 GB-month storage, 1 million Class A operations per month, 10 million Class B operations per month.

Indexes in `schema.sql` are required because D1 rows read are counted by scanned
rows. `get_all_*` and description searches must remain limited or paginated when
full production data is imported. Workers Paid should be considered only if real
traffic or full-data scans exceed the free tier.

You can estimate planned usage against the free tier with:

```bash
npm run estimate:cost -- usage.json
```

The input JSON accepts `workerRequestsPerDay`, `d1RowsReadPerDay`,
`d1RowsWrittenPerDay`, `d1StorageBytes`, `r2StorageBytesMonth`,
`r2ClassAOpsMonth`, and `r2ClassBOpsMonth`.

## Full Data Rollout

Recommended rollout order:

1. Fetch current STIX snapshots:

   ```bash
   npm run fetch:stix
   ```

2. Generate enterprise D1 seed SQL:

   ```bash
   node worker/scripts/import-stix.mjs enterprise data/stix/enterprise-attack.json /tmp/enterprise-seed.sql
   ```

   By default, the seed stores `{}` in `raw_json` to avoid D1 `SQLITE_TOOBIG`
   failures from oversized single statements. The full STIX snapshot is stored
   in R2 in step 4. Use `--include-raw-json` only for local debugging.

3. Apply schema and seed SQL to a D1 database:

   ```bash
   cd worker
   npx wrangler d1 execute mitre-attack-mcp --file schema.sql
   npx wrangler d1 execute mitre-attack-mcp --file /tmp/enterprise-seed.sql
   ```

4. Upload raw snapshots to R2:

   ```bash
   cd worker
   npx wrangler r2 object put mitre-attack-stix-snapshots/enterprise-attack.json --file ../data/stix/enterprise-attack.json --remote
   npx wrangler r2 object put mitre-attack-stix-snapshots/mobile-attack.json --file ../data/stix/mobile-attack.json --remote
   npx wrangler r2 object put mitre-attack-stix-snapshots/ics-attack.json --file ../data/stix/ics-attack.json --remote
   ```

5. Run the dry-run bundle check before deployment:

   ```bash
   npm run build:worker
   ```

6. Validate the real enterprise snapshot locally before remote import:

   ```bash
   npm run smoke:full-enterprise
   ```

   This downloads the current enterprise STIX snapshot, generates D1 seed SQL,
   loads it into SQLite with `schema.sql`, verifies `T1059.001` resolves to
   `PowerShell`, and prints a free-tier usage estimate.

7. Optional local Worker runtime verification:

   ```bash
   cd worker
   WRANGLER_SEND_METRICS=false XDG_CONFIG_HOME=/tmp/mitre-attack-wrangler-config npx wrangler dev --local --ip 127.0.0.1 --port 8787
   ```

   Then call `/mcp` from another shell:

   ```bash
   curl -sS -X POST http://127.0.0.1:8787/mcp \
     -H 'Accept: application/json, text/event-stream' \
     -H 'Content-Type: application/json' \
     -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_name","arguments":{"stix_id":"attack-pattern--powershell"}}}'
   ```

Use enterprise as the first live dataset. Add mobile and ICS after reviewing D1
row-read metrics, because ICS snapshots are materially larger than enterprise
and mobile.

## Tests

Run:

```bash
npm test
```

The current tests cover:

- STIX fixture import for enterprise, mobile, and ICS.
- SQL importer output for D1 seeds.
- Full enterprise snapshot download, import, SQLite load, lookup, and free-tier estimate.
- All 15 core tools against golden fixture behavior.
- ATT&CK Navigator layer JSON generation.
- Bearer token authorization.
- MCP SDK Streamable HTTP `tools/list` and `tools/call`.
- R2 snapshot retrieval path.
- D1 schema indexes and Wrangler bindings.
- MITRE snapshot source URL resolution.
- Wrangler dry-run script safety.
- Free-tier cost estimator behavior.

Production dependencies currently audit clean with:

```bash
npm audit --omit=dev
```

Remote deployment smoke test:

```bash
npm run smoke:remote-worker
```

This reads `AUTH_TOKEN` from `.env` and defaults to the deployed workers.dev URL.
