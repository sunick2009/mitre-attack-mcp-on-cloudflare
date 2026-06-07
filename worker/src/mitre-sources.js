import { normalizeDomain } from "./stix.js";

const REPOSITORY_RAW_BASE =
  "https://raw.githubusercontent.com/mitre-attack/attack-stix-data/master";

export function stixSnapshotPath(domain) {
  const normalizedDomain = normalizeDomain(domain);
  return `${normalizedDomain}-attack/${normalizedDomain}-attack.json`;
}

export function stixSnapshotUrl(domain) {
  return `${REPOSITORY_RAW_BASE}/${stixSnapshotPath(domain)}`;
}

export function stixSnapshotFileName(domain) {
  const normalizedDomain = normalizeDomain(domain);
  return `${normalizedDomain}-attack.json`;
}
