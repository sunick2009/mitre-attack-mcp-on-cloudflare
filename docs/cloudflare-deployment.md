# Cloudflare Deployment Runbook

This runbook records the actual Cloudflare deployment path used for the
Cloudflare Remote MCP refactor. It is intentionally operational: commands,
expected outputs, failure modes, and recovery steps.

## Current Deployment

- Worker name: `mitre-attack-mcp`
- D1 database name: `mitre-attack-mcp`
- R2 bucket: `mitre-attack-stix-snapshots`
- Initial live domain: `enterprise`
- Auth model: `Authorization: Bearer <AUTH_TOKEN>`

The deployed Worker was verified with:

```bash
npm run smoke:remote-worker
```

Expected successful output:

```text
remote-worker-smoke: ok <your-worker-url>
```

## Prerequisites

Run from the repository root unless a command explicitly says `cd worker`.

```bash
npm ci
npx wrangler login
```

Create or confirm the remote resources:

```bash
cd worker
npx wrangler d1 create mitre-attack-mcp
npx wrangler r2 bucket create mitre-attack-stix-snapshots
```

After `wrangler d1 create`, create local `worker/wrangler.toml` from the
tracked example:

```bash
npm run setup:wrangler
```

Then replace `replace-with-cloudflare-d1-database-id` with the database id
printed by Wrangler. `worker/wrangler.toml` is intentionally ignored by git.

Configure the Worker secret:

```bash
cd worker
npx wrangler secret put AUTH_TOKEN
```

Do not commit `.env`. It is only used for local smoke scripts.

## Prepare Enterprise Data

From the repository root:

```bash
npm run fetch:stix
node worker/scripts/import-stix.mjs enterprise data/stix/enterprise-attack.json /tmp/enterprise-seed.sql
```

Important: the importer now omits full STIX `raw_json` by default and writes
`{}` into that column. This avoids D1 `SQLITE_TOOBIG` errors from oversized
single SQL statements. Full raw STIX belongs in R2.

Confirm the generated seed is compact:

```bash
ls -lh /tmp/enterprise-seed.sql
head -5 /tmp/enterprise-seed.sql
```

Expected signs:

```text
15M ... /tmp/enterprise-seed.sql
-- raw_json omitted for D1 statement-size safety; full STIX snapshots belong in R2
... raw_json) VALUES (..., '{}');
```

Do not use `--include-raw-json` for remote D1 import.

## Import D1

From `worker/`:

```bash
cd worker
npx wrangler d1 execute mitre-attack-mcp --remote --file schema.sql
npx wrangler d1 execute mitre-attack-mcp --remote --file /tmp/enterprise-seed.sql
```

The schema import should execute 10 statements. The enterprise seed import
should write roughly:

```text
objects=4818 relationships=21025
```

If the schema already exists, rerunning it is safe because it uses
`CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS`.

## Upload R2 Snapshot

From `worker/`:

```bash
npx wrangler r2 object put mitre-attack-stix-snapshots/enterprise-attack.json --file ../data/stix/enterprise-attack.json --remote
```

The `--remote` flag matters. Without it, Wrangler may upload to local R2 state,
and the deployed Worker will return `404` for `/snapshots/enterprise`.

## Deploy Worker

From `worker/`:

```bash
npx wrangler deploy
```

The deployment used in this run reported:

```text
Total Upload: 1181.98 KiB / gzip: 198.55 KiB
Worker Startup Time: 36 ms
https://mitre-attack-mcp.<your-subdomain>.workers.dev
```

The bundle is below the Cloudflare Workers Free script-size limit.

## Remote E2E Verification

Create `.env` at the repository root:

```bash
AUTH_TOKEN=<same token configured with wrangler secret put AUTH_TOKEN>
```

Add the deployed URL:

```bash
WORKER_URL=https://mitre-attack-mcp.<your-subdomain>.workers.dev
```

Run:

```bash
npm run smoke:remote-worker
```

This verifies:

- Unauthorized `/mcp` returns `401`.
- Unauthorized `/snapshots/enterprise` returns `401`.
- Authenticated `tools/list` returns 15 tools.
- Authenticated `get_object_by_attack_id` for `T1059.001` returns PowerShell.
- Authenticated `/snapshots/enterprise` returns the uploaded STIX snapshot.

Manual MCP e2e request:

```bash
export WORKER_URL="https://mitre-attack-mcp.<your-subdomain>.workers.dev"
export AUTH_TOKEN="<token>"

curl -sS -X POST "$WORKER_URL/mcp" \
  -H "Authorization: Bearer $AUTH_TOKEN" \
  -H "Accept: application/json, text/event-stream" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_object_by_attack_id","arguments":{"attack_id":"T1059.001","stix_type":"attack-pattern"}}}'
```

Expected response contains:

```text
Name: PowerShell
ID: T1059.001
```

## Troubleshooting

### `Cannot find module ... worker/worker/scripts/import-stix.mjs`

Cause: command was run from `worker/` while using a repository-root path:

```bash
node worker/scripts/import-stix.mjs ...
```

Fix from repository root:

```bash
cd /Users/susu/Code/mitre-attack-mcp-on-cloudflare
node worker/scripts/import-stix.mjs enterprise data/stix/enterprise-attack.json /tmp/enterprise-seed.sql
```

Fix from `worker/`:

```bash
cd /Users/susu/Code/mitre-attack-mcp-on-cloudflare/worker
node scripts/import-stix.mjs enterprise ../data/stix/enterprise-attack.json /tmp/enterprise-seed.sql
```

### D1 import: `statement too long: SQLITE_TOOBIG`

Cause: `/tmp/enterprise-seed.sql` is likely an old seed that includes full
`raw_json`.

Confirm:

```bash
ls -lh /tmp/enterprise-seed.sql
head -5 /tmp/enterprise-seed.sql
```

Bad signs:

```text
52M ... /tmp/enterprise-seed.sql
... raw_json) VALUES (... '{"type":"x-mitre-collection", ... }');
```

Fix:

```bash
cd /Users/susu/Code/mitre-attack-mcp-on-cloudflare
node worker/scripts/import-stix.mjs enterprise data/stix/enterprise-attack.json /tmp/enterprise-seed.sql
```

Good signs:

```text
15M ... /tmp/enterprise-seed.sql
-- raw_json omitted for D1 statement-size safety; full STIX snapshots belong in R2
... raw_json) VALUES (..., '{}');
```

Then retry:

```bash
cd worker
npx wrangler d1 execute mitre-attack-mcp --remote --file /tmp/enterprise-seed.sql
```

### `/snapshots/enterprise` returns `404`

Cause: snapshot was uploaded to local R2, not remote R2.

Bad output:

```text
Resource location: local
```

Fix:

```bash
cd worker
npx wrangler r2 object put mitre-attack-stix-snapshots/enterprise-attack.json --file ../data/stix/enterprise-attack.json --remote
```

Expected output:

```text
Resource location: remote
Upload complete.
```

### `/mcp` returns `401`

This is correct without a bearer token.

For e2e, ensure `.env` at repository root contains:

```bash
AUTH_TOKEN=<token configured in Cloudflare Worker secret>
```

Then run:

```bash
npm run smoke:remote-worker
```

## Cost Notes

The real enterprise local smoke measured:

```text
objects=4818 relationships=21025
stixBytes=53277393
seedBytes=15309769
d1RowsWrittenPerDay: 25843/100000 (26%) within-free-tier
d1StorageBytes: 15309769/5368709120 (0%) within-free-tier
r2StorageBytesMonth: 53277393/10737418240 (0%) within-free-tier
```

This supports enterprise on the free tier for the initial import. Runtime D1
row-read usage still needs observation from the Cloudflare dashboard after real
traffic.

## Next Rollout Steps

Recommended order:

1. Observe D1 reads, Worker requests, and R2 operations for enterprise.
2. Add mobile after enterprise metrics are stable.
3. Add ICS last. ICS snapshots are materially larger and should be reviewed
   separately before remote import.
4. Consider OAuth only if the Worker will be exposed beyond personal or
   controlled use.
