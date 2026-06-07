import { normalizeDomain } from "./stix.js";

const TOOL_DEFINITIONS = [
  ["get_object_by_attack_id", "Get object by ATT&CK ID"],
  ["get_object_by_stix_id", "Get object by STIX ID"],
  ["get_objects_by_name", "Get objects by exact name"],
  ["get_objects_by_content", "Get objects by description content"],
  ["get_stix_type", "Get STIX type by STIX ID"],
  ["get_attack_id", "Get ATT&CK ID by STIX ID"],
  ["get_name", "Get name by STIX ID"],
  ["get_groups_by_alias", "Get groups by alias"],
  ["get_techniques_used_by_group", "Get techniques used by group STIX ID"],
  ["get_software_used_by_group", "Get software used by group STIX ID"],
  ["get_groups_using_technique", "Get groups using technique STIX ID"],
  ["get_software_using_technique", "Get software using technique STIX ID"],
  ["get_all_techniques", "Get all active techniques"],
  ["get_all_groups", "Get all active groups"],
  ["generate_layer", "Generate ATT&CK Navigator layer JSON"],
];

export function listTools() {
  return TOOL_DEFINITIONS.map(([name, description]) => ({
    name,
    description,
    inputSchema: {
      type: "object",
      properties: {
        domain: {
          type: "string",
          enum: ["enterprise", "mobile", "ics"],
          default: "enterprise",
        },
      },
      additionalProperties: true,
    },
  }));
}

function aliasesLine(object) {
  return object.aliases?.length ? `\nAliases: ${JSON.stringify(object.aliases)}` : "";
}

export function formatObjects(objects, includeDescription = false) {
  return objects
    .filter(Boolean)
    .map((object) => {
      let result = "";
      if (object.source_ref) {
        result += `Source Reference: ${object.source_ref}\n`;
      }
      if (object.name) {
        result += `Name: ${object.name}\n`;
      }
      result += `ID: ${object.attack_id ?? "None"}\n`;
      result += `STIX ID: ${object.stix_id ?? object.id}`;
      if (includeDescription && object.description) {
        result += `\nDescription: ${object.description}`;
      }
      result += aliasesLine(object);
      return result;
    })
    .join("\n---\n");
}

function getDomain(args) {
  return normalizeDomain(args.domain ?? "enterprise");
}

async function relatedObjects(store, domain, criteria, targetSelector) {
  const relationships = await store.findRelationships(domain, criteria);
  const objects = [];
  for (const relationship of relationships) {
    const stixId = targetSelector(relationship);
    const object = await store.findObjectByStixId(domain, stixId);
    if (object && !object.revoked && !object.deprecated) {
      objects.push(object);
    }
  }
  return objects;
}

export async function callTool(store, name, args = {}) {
  const domain = getDomain(args);
  const includeDescription = Boolean(args.include_description);

  switch (name) {
    case "get_object_by_attack_id": {
      const object = await store.findObjectByAttackId(
        domain,
        required(args, "attack_id"),
        args.stix_type,
      );
      return formatObjects([object], includeDescription);
    }
    case "get_object_by_stix_id": {
      const object = await store.findObjectByStixId(domain, required(args, "stix_id"));
      return formatObjects([object], includeDescription);
    }
    case "get_objects_by_name": {
      const objects = await store.findObjectsByName(
        domain,
        required(args, "name"),
        args.stix_type,
      );
      return formatObjects(objects, includeDescription);
    }
    case "get_objects_by_content": {
      const objects = await store.findObjectsByContent(
        domain,
        required(args, "content"),
        args.object_type,
      );
      return formatObjects(objects, includeDescription);
    }
    case "get_stix_type": {
      const object = await store.findObjectByStixId(domain, required(args, "stix_id"));
      return `STIX Type: ${object?.type ?? "None"}`;
    }
    case "get_attack_id": {
      const object = await store.findObjectByStixId(domain, required(args, "stix_id"));
      return `ATT&CK ID: ${object?.attack_id ?? "None"}`;
    }
    case "get_name": {
      const object = await store.findObjectByStixId(domain, required(args, "stix_id"));
      return `Name: ${object?.name ?? "None"}`;
    }
    case "get_groups_by_alias": {
      const groups = await store.findObjectsByAlias(
        domain,
        required(args, "alias"),
        "intrusion-set",
      );
      return formatObjects(groups, includeDescription);
    }
    case "get_techniques_used_by_group": {
      const techniques = await relatedObjects(
        store,
        domain,
        {
          relationship_type: "uses",
          source_ref: required(args, "group_stix_id"),
        },
        (relationship) => relationship.target_ref,
      );
      return formatObjects(
        techniques.filter((object) => object.type === "attack-pattern"),
        includeDescription,
      );
    }
    case "get_software_used_by_group": {
      const software = await relatedObjects(
        store,
        domain,
        {
          relationship_type: "uses",
          source_ref: required(args, "group_stix_id"),
        },
        (relationship) => relationship.target_ref,
      );
      return formatObjects(
        software.filter((object) => object.type === "malware" || object.type === "tool"),
        includeDescription,
      );
    }
    case "get_groups_using_technique": {
      const groups = await relatedObjects(
        store,
        domain,
        {
          relationship_type: "uses",
          target_ref: required(args, "technique_stix_id"),
        },
        (relationship) => relationship.source_ref,
      );
      return formatObjects(
        groups.filter((object) => object.type === "intrusion-set"),
        includeDescription,
      );
    }
    case "get_software_using_technique": {
      const software = await relatedObjects(
        store,
        domain,
        {
          relationship_type: "uses",
          target_ref: required(args, "technique_stix_id"),
        },
        (relationship) => relationship.source_ref,
      );
      return formatObjects(
        software.filter((object) => object.type === "malware" || object.type === "tool"),
        includeDescription,
      );
    }
    case "get_all_techniques": {
      const techniques = await store.listObjectsByType(domain, "attack-pattern");
      return formatObjects(techniques, includeDescription);
    }
    case "get_all_groups": {
      const groups = await store.listObjectsByType(domain, "intrusion-set");
      return formatObjects(groups, includeDescription);
    }
    case "generate_layer":
      return generateLayer(store, domain, required(args, "attack_id"), args.score ?? 1);
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

export async function generateLayer(store, domain, attackId, score) {
  if (!/^[GMSD]\d+$/.test(attackId)) {
    return "Validation error: match must be a valid ATT&CK ID format (GXXX, MXXX, SXXX, or DXXX)";
  }
  const source = await store.findObjectByAttackId(domain, attackId);
  if (!source) {
    return `No object found for '${attackId}' in the '${domain}' domain.`;
  }

  const relationshipType = attackId.startsWith("M") ? "mitigates" : "uses";
  const relationships = await store.findRelationships(domain, {
    relationship_type: relationshipType,
    source_ref: source.stix_id,
  });
  const techniques = [];
  for (const relationship of relationships) {
    const object = await store.findObjectByStixId(domain, relationship.target_ref);
    if (object?.type === "attack-pattern" && object.attack_id) {
      techniques.push({ techniqueID: object.attack_id, score });
    }
  }

  if (techniques.length === 0) {
    return `No techniques found for '${attackId}' in the '${domain}' domain.`;
  }

  return JSON.stringify({
    name: "layer",
    versions: { attack: "16", navigator: "5.1.0", layer: "4.5" },
    domain: `${domain}-attack`,
    description: "",
    techniques,
  });
}

function required(args, key) {
  if (args[key] === undefined || args[key] === null || args[key] === "") {
    throw new Error(`Missing required argument: ${key}`);
  }
  return args[key];
}
