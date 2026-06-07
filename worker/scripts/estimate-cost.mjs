#!/usr/bin/env node
import fs from "node:fs/promises";
import { estimateFreeTierUsage, formatCostEstimate } from "../src/cost.js";

async function main() {
  const [, , inputPath] = process.argv;
  if (!inputPath) {
    console.error("Usage: node worker/scripts/estimate-cost.mjs <usage.json>");
    process.exit(2);
  }

  const input = JSON.parse(await fs.readFile(inputPath, "utf8"));
  process.stdout.write(`${formatCostEstimate(estimateFreeTierUsage(input))}\n`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
