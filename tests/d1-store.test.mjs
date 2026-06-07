import assert from "node:assert/strict";
import test from "node:test";
import { D1AttackStore } from "../worker/src/store.js";
import { importStixBundle } from "../worker/src/stix.js";
import { callTool } from "../worker/src/tools.js";
import { loadFixture } from "./helpers.mjs";

class FakeD1Database {
  constructor() {
    this.objects = new Map();
    this.relationships = new Map();
    this.executedSql = [];
  }

  prepare(sql) {
    return new FakeD1Statement(this, sql);
  }
}

class FakeD1Statement {
  constructor(database, sql) {
    this.database = database;
    this.sql = sql;
    this.values = [];
  }

  bind(...values) {
    this.values = values;
    return this;
  }

  async run() {
    this.database.executedSql.push(this.sql);
    if (this.sql.startsWith("INSERT OR REPLACE INTO objects")) {
      const [
        domain,
        stix_id,
        attack_id,
        type,
        name,
        description,
        aliases_json,
        platforms_json,
        tactics_json,
        created,
        modified,
        revoked,
        deprecated,
        raw_json,
      ] = this.values;
      this.database.objects.set(`${domain}:${stix_id}`, {
        domain,
        stix_id,
        attack_id,
        type,
        name,
        description,
        aliases_json,
        platforms_json,
        tactics_json,
        created,
        modified,
        revoked,
        deprecated,
        raw_json,
      });
      return { success: true };
    }

    if (this.sql.startsWith("INSERT OR REPLACE INTO relationships")) {
      const [
        domain,
        relationship_id,
        relationship_type,
        source_ref,
        target_ref,
        description,
        raw_json,
      ] = this.values;
      this.database.relationships.set(`${domain}:${relationship_id}`, {
        domain,
        relationship_id,
        relationship_type,
        source_ref,
        target_ref,
        description,
        raw_json,
      });
      return { success: true };
    }

    throw new Error(`Unsupported run SQL: ${this.sql}`);
  }

  async first() {
    this.database.executedSql.push(this.sql);
    const results = await this.matchObjects();
    return results[0] ?? null;
  }

  async all() {
    this.database.executedSql.push(this.sql);
    if (this.sql.includes("FROM relationships")) {
      return { results: this.matchRelationships() };
    }
    return { results: await this.matchObjects() };
  }

  async matchObjects() {
    const rows = [...this.database.objects.values()];
    if (this.sql.includes("WHERE domain = ? AND attack_id = ?")) {
      const [domain, attackId, type] = this.values;
      return rows.filter(
        (row) =>
          row.domain === domain &&
          row.attack_id === attackId &&
          (!this.sql.includes("AND type = ?") || row.type === type),
      );
    }
    if (this.sql.includes("WHERE domain = ? AND stix_id = ?")) {
      const [domain, stixId] = this.values;
      return rows.filter((row) => row.domain === domain && row.stix_id === stixId);
    }
    if (this.sql.includes("WHERE domain = ? AND name = ?")) {
      const [domain, name, type] = this.values;
      return rows.filter(
        (row) =>
          row.domain === domain &&
          row.name === name &&
          (!this.sql.includes("AND type = ?") || row.type === type),
      );
    }
    if (this.sql.includes("WHERE domain = ? AND description LIKE ?")) {
      const [domain, pattern, maybeTypeOrLimit] = this.values;
      const type = this.sql.includes("AND type = ?") ? maybeTypeOrLimit : null;
      const needle = pattern.replaceAll("%", "");
      return rows.filter(
        (row) =>
          row.domain === domain &&
          row.description?.includes(needle) &&
          (!type || row.type === type),
      );
    }
    if (this.sql.includes("WHERE domain = ? AND aliases_json LIKE ?")) {
      const [domain, pattern, type] = this.values;
      const needle = pattern.replaceAll("%", "");
      return rows.filter(
        (row) =>
          row.domain === domain &&
          row.aliases_json.includes(needle) &&
          (!this.sql.includes("AND type = ?") || row.type === type),
      );
    }
    if (this.sql.includes("WHERE domain = ? AND type = ?")) {
      const [domain, type, limit] = this.values;
      return rows
        .filter(
          (row) =>
            row.domain === domain &&
            row.type === type &&
            (!this.sql.includes("revoked = 0") ||
              (row.revoked === 0 && row.deprecated === 0)),
        )
        .slice(0, limit);
    }
    throw new Error(`Unsupported object SQL: ${this.sql}`);
  }

  matchRelationships() {
    const rows = [...this.database.relationships.values()];
    const [domain, ...rest] = this.values;
    let index = 0;
    return rows.filter((row) => {
      if (row.domain !== domain) return false;
      for (const key of ["relationship_type", "source_ref", "target_ref"]) {
        if (this.sql.includes(`${key} = ?`)) {
          if (row[key] !== rest[index]) return false;
          index += 1;
        }
      }
      index = 0;
      return true;
    });
  }
}

test("D1AttackStore imports and queries fixture data through D1-style APIs", async () => {
  const database = new FakeD1Database();
  const store = new D1AttackStore(database);
  await importStixBundle(store, "enterprise", await loadFixture("enterprise-attack.json"));

  assert.equal(
    await callTool(store, "get_name", {
      stix_id: "attack-pattern--powershell",
    }),
    "Name: PowerShell",
  );
  assert.match(
    await callTool(store, "get_techniques_used_by_group", {
      group_stix_id: "intrusion-set--alpha",
    }),
    /ID: T1566\.001/,
  );
  assert.equal(database.objects.size, 5);
  assert.equal(database.relationships.size, 4);
});

test("D1AttackStore uses indexed lookup predicates for cost-sensitive queries", async () => {
  const database = new FakeD1Database();
  const store = new D1AttackStore(database);
  await importStixBundle(store, "enterprise", await loadFixture("enterprise-attack.json"));

  await store.findObjectByAttackId("enterprise", "G0001", "intrusion-set");
  await store.findRelationships("enterprise", {
    relationship_type: "uses",
    source_ref: "intrusion-set--alpha",
  });

  const sql = database.executedSql.join("\n");
  assert.match(sql, /WHERE domain = \? AND attack_id = \? AND type = \?/);
  assert.match(sql, /relationship_type = \?/);
  assert.match(sql, /source_ref = \?/);
  assert.equal(
    await callTool(store, "get_object_by_attack_id", {
      attack_id: "G0001",
      stix_type: "intrusion-set",
    }),
    'Name: Alpha Group\nID: G0001\nSTIX ID: intrusion-set--alpha\nAliases: ["Alpha","Example Alpha"]',
  );
});
