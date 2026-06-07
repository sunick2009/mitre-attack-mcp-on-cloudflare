CREATE TABLE IF NOT EXISTS objects (
  domain TEXT NOT NULL,
  stix_id TEXT NOT NULL,
  attack_id TEXT,
  type TEXT NOT NULL,
  name TEXT,
  description TEXT,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  platforms_json TEXT NOT NULL DEFAULT '[]',
  tactics_json TEXT NOT NULL DEFAULT '[]',
  created TEXT,
  modified TEXT,
  revoked INTEGER NOT NULL DEFAULT 0,
  deprecated INTEGER NOT NULL DEFAULT 0,
  raw_json TEXT NOT NULL,
  PRIMARY KEY (domain, stix_id)
);

CREATE TABLE IF NOT EXISTS relationships (
  domain TEXT NOT NULL,
  relationship_id TEXT NOT NULL,
  relationship_type TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  target_ref TEXT NOT NULL,
  description TEXT,
  raw_json TEXT NOT NULL,
  PRIMARY KEY (domain, relationship_id)
);

CREATE INDEX IF NOT EXISTS idx_objects_domain_attack_id
  ON objects (domain, attack_id);

CREATE INDEX IF NOT EXISTS idx_objects_domain_type_name
  ON objects (domain, type, name);

CREATE INDEX IF NOT EXISTS idx_objects_domain_type
  ON objects (domain, type);

CREATE INDEX IF NOT EXISTS idx_objects_domain_modified
  ON objects (domain, modified);

CREATE INDEX IF NOT EXISTS idx_relationships_domain_source
  ON relationships (domain, source_ref);

CREATE INDEX IF NOT EXISTS idx_relationships_domain_target
  ON relationships (domain, target_ref);

CREATE INDEX IF NOT EXISTS idx_relationships_domain_type_source
  ON relationships (domain, relationship_type, source_ref);

CREATE INDEX IF NOT EXISTS idx_relationships_domain_type_target
  ON relationships (domain, relationship_type, target_ref);
