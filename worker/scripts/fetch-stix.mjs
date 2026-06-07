#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { DOMAINS, normalizeDomain } from "../src/stix.js";
import { stixSnapshotFileName, stixSnapshotUrl } from "../src/mitre-sources.js";

async function main() {
  const [, , domainArg = "enterprise", outputDir = "data/stix"] = process.argv;
  const domains = domainArg === "all" ? [...DOMAINS] : [normalizeDomain(domainArg)];

  await fs.mkdir(outputDir, { recursive: true });

  for (const domain of domains) {
    const url = stixSnapshotUrl(domain);
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
    }

    const outputPath = path.join(outputDir, stixSnapshotFileName(domain));
    await fs.writeFile(outputPath, await response.text());
    console.log(`${domain}: ${outputPath}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
