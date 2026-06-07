import { normalizeDomain } from "./stix.js";

function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function hydrateObject(row) {
  if (!row) return null;
  return {
    ...row,
    aliases: parseJsonArray(row.aliases_json),
    platforms: parseJsonArray(row.platforms_json),
    tactics: parseJsonArray(row.tactics_json),
    revoked: Boolean(row.revoked),
    deprecated: Boolean(row.deprecated),
  };
}

export class MemoryAttackStore {
  constructor() {
    this.objects = new Map();
    this.relationships = new Map();
  }

  key(domain, id) {
    return `${normalizeDomain(domain)}:${id}`;
  }

  async upsertObject(object) {
    this.objects.set(this.key(object.domain, object.stix_id), object);
  }

  async upsertRelationship(relationship) {
    this.relationships.set(
      this.key(relationship.domain, relationship.relationship_id),
      relationship,
    );
  }

  async findObjectByAttackId(domain, attackId, type = null) {
    const normalizedDomain = normalizeDomain(domain);
    return hydrateObject(
      [...this.objects.values()].find(
        (object) =>
          object.domain === normalizedDomain &&
          object.attack_id === attackId &&
          (!type || object.type === type),
      ),
    );
  }

  async findObjectByStixId(domain, stixId) {
    return hydrateObject(this.objects.get(this.key(domain, stixId)));
  }

  async findObjectsByName(domain, name, type = null) {
    const normalizedDomain = normalizeDomain(domain);
    return [...this.objects.values()]
      .filter(
        (object) =>
          object.domain === normalizedDomain &&
          object.name === name &&
          (!type || object.type === type),
      )
      .map(hydrateObject);
  }

  async findObjectsByContent(domain, content, type = null, limit = 50) {
    const normalizedDomain = normalizeDomain(domain);
    return [...this.objects.values()]
      .filter(
        (object) =>
          object.domain === normalizedDomain &&
          (!type || object.type === type) &&
          object.description &&
          object.description.includes(content),
      )
      .slice(0, limit)
      .map(hydrateObject);
  }

  async findObjectsByAlias(domain, alias, type = null) {
    const normalizedDomain = normalizeDomain(domain);
    return [...this.objects.values()]
      .map(hydrateObject)
      .filter(
        (object) =>
          object.domain === normalizedDomain &&
          (!type || object.type === type) &&
          object.aliases.includes(alias),
      );
  }

  async listObjectsByType(domain, type, includeRevokedDeprecated = false, limit = 200) {
    const normalizedDomain = normalizeDomain(domain);
    return [...this.objects.values()]
      .filter(
        (object) =>
          object.domain === normalizedDomain &&
          object.type === type &&
          (includeRevokedDeprecated || (!object.revoked && !object.deprecated)),
      )
      .slice(0, limit)
      .map(hydrateObject);
  }

  async findRelationships(domain, criteria) {
    const normalizedDomain = normalizeDomain(domain);
    return [...this.relationships.values()].filter((relationship) => {
      if (relationship.domain !== normalizedDomain) return false;
      if (
        criteria.relationship_type &&
        relationship.relationship_type !== criteria.relationship_type
      ) {
        return false;
      }
      if (criteria.source_ref && relationship.source_ref !== criteria.source_ref) {
        return false;
      }
      if (criteria.target_ref && relationship.target_ref !== criteria.target_ref) {
        return false;
      }
      return true;
    });
  }
}

export class D1AttackStore {
  constructor(database) {
    this.database = database;
  }

  async upsertObject(object) {
    await this.database
      .prepare(
        `INSERT OR REPLACE INTO objects (
          domain, stix_id, attack_id, type, name, description, aliases_json,
          platforms_json, tactics_json, created, modified, revoked, deprecated, raw_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        object.domain,
        object.stix_id,
        object.attack_id,
        object.type,
        object.name,
        object.description,
        object.aliases_json,
        object.platforms_json,
        object.tactics_json,
        object.created,
        object.modified,
        object.revoked,
        object.deprecated,
        object.raw_json,
      )
      .run();
  }

  async upsertRelationship(relationship) {
    await this.database
      .prepare(
        `INSERT OR REPLACE INTO relationships (
          domain, relationship_id, relationship_type, source_ref, target_ref, description, raw_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        relationship.domain,
        relationship.relationship_id,
        relationship.relationship_type,
        relationship.source_ref,
        relationship.target_ref,
        relationship.description,
        relationship.raw_json,
      )
      .run();
  }

  async firstObject(sql, values) {
    return hydrateObject(await this.database.prepare(sql).bind(...values).first());
  }

  async allObjects(sql, values) {
    const result = await this.database.prepare(sql).bind(...values).all();
    return (result.results ?? []).map(hydrateObject);
  }

  async findObjectByAttackId(domain, attackId, type = null) {
    const values = [normalizeDomain(domain), attackId];
    const typeClause = type ? " AND type = ?" : "";
    if (type) values.push(type);
    return this.firstObject(
      `SELECT * FROM objects WHERE domain = ? AND attack_id = ?${typeClause} LIMIT 1`,
      values,
    );
  }

  async findObjectByStixId(domain, stixId) {
    return this.firstObject(
      "SELECT * FROM objects WHERE domain = ? AND stix_id = ? LIMIT 1",
      [normalizeDomain(domain), stixId],
    );
  }

  async findObjectsByName(domain, name, type = null) {
    const values = [normalizeDomain(domain), name];
    const typeClause = type ? " AND type = ?" : "";
    if (type) values.push(type);
    return this.allObjects(
      `SELECT * FROM objects WHERE domain = ? AND name = ?${typeClause} ORDER BY attack_id`,
      values,
    );
  }

  async findObjectsByContent(domain, content, type = null, limit = 50) {
    const values = [normalizeDomain(domain), `%${content}%`];
    const typeClause = type ? " AND type = ?" : "";
    if (type) values.push(type);
    values.push(limit);
    return this.allObjects(
      `SELECT * FROM objects WHERE domain = ? AND description LIKE ?${typeClause} LIMIT ?`,
      values,
    );
  }

  async findObjectsByAlias(domain, alias, type = null) {
    const values = [normalizeDomain(domain), `%"${alias}"%`];
    const typeClause = type ? " AND type = ?" : "";
    if (type) values.push(type);
    return this.allObjects(
      `SELECT * FROM objects WHERE domain = ? AND aliases_json LIKE ?${typeClause}`,
      values,
    );
  }

  async listObjectsByType(domain, type, includeRevokedDeprecated = false, limit = 200) {
    const activeClause = includeRevokedDeprecated
      ? ""
      : " AND revoked = 0 AND deprecated = 0";
    return this.allObjects(
      `SELECT * FROM objects WHERE domain = ? AND type = ?${activeClause} ORDER BY attack_id LIMIT ?`,
      [normalizeDomain(domain), type, limit],
    );
  }

  async findRelationships(domain, criteria) {
    const clauses = ["domain = ?"];
    const values = [normalizeDomain(domain)];
    for (const key of ["relationship_type", "source_ref", "target_ref"]) {
      if (criteria[key]) {
        clauses.push(`${key} = ?`);
        values.push(criteria[key]);
      }
    }
    const result = await this.database
      .prepare(`SELECT * FROM relationships WHERE ${clauses.join(" AND ")}`)
      .bind(...values)
      .all();
    return result.results ?? [];
  }
}
