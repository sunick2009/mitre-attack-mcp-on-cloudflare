export const DOMAINS = new Set(["enterprise", "mobile", "ics"]);

export function normalizeDomain(domain = "enterprise") {
  const normalized = String(domain || "enterprise").toLowerCase();
  if (!DOMAINS.has(normalized)) {
    throw new Error(`Invalid domain: ${domain}`);
  }
  return normalized;
}

export function extractAttackId(stixObject) {
  const refs = Array.isArray(stixObject.external_references)
    ? stixObject.external_references
    : [];
  const attackRef = refs.find(
    (ref) => ref.source_name === "mitre-attack" && ref.external_id,
  );
  return attackRef ? attackRef.external_id : null;
}

export function normalizeObject(domain, stixObject) {
  const aliases = [
    ...(Array.isArray(stixObject.aliases) ? stixObject.aliases : []),
    ...(Array.isArray(stixObject.x_mitre_aliases)
      ? stixObject.x_mitre_aliases
      : []),
  ];
  const platforms = Array.isArray(stixObject.x_mitre_platforms)
    ? stixObject.x_mitre_platforms
    : [];
  const tactics = Array.isArray(stixObject.kill_chain_phases)
    ? stixObject.kill_chain_phases
        .filter((phase) => phase.kill_chain_name?.endsWith("-attack"))
        .map((phase) => phase.phase_name)
    : [];

  return {
    domain: normalizeDomain(domain),
    stix_id: stixObject.id,
    attack_id: extractAttackId(stixObject),
    type: stixObject.type,
    name: stixObject.name ?? null,
    description: stixObject.description ?? null,
    aliases_json: JSON.stringify([...new Set(aliases)]),
    platforms_json: JSON.stringify(platforms),
    tactics_json: JSON.stringify(tactics),
    created: stixObject.created ?? null,
    modified: stixObject.modified ?? null,
    revoked: stixObject.revoked ? 1 : 0,
    deprecated: stixObject.x_mitre_deprecated ? 1 : 0,
    raw_json: JSON.stringify(stixObject),
  };
}

export function normalizeRelationship(domain, relationship) {
  return {
    domain: normalizeDomain(domain),
    relationship_id: relationship.id,
    relationship_type: relationship.relationship_type,
    source_ref: relationship.source_ref,
    target_ref: relationship.target_ref,
    description: relationship.description ?? null,
    raw_json: JSON.stringify(relationship),
  };
}

export async function importStixBundle(store, domain, bundle) {
  const normalizedDomain = normalizeDomain(domain);
  const objects = Array.isArray(bundle.objects) ? bundle.objects : [];
  let objectCount = 0;
  let relationshipCount = 0;

  for (const item of objects) {
    if (!item || typeof item !== "object" || !item.id || !item.type) {
      continue;
    }

    if (item.type === "relationship") {
      await store.upsertRelationship(normalizeRelationship(normalizedDomain, item));
      relationshipCount += 1;
    } else {
      await store.upsertObject(normalizeObject(normalizedDomain, item));
      objectCount += 1;
    }
  }

  return { domain: normalizedDomain, objectCount, relationshipCount };
}
