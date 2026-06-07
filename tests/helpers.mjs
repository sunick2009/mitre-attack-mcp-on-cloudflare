import fs from "node:fs/promises";
import { MemoryAttackStore } from "../worker/src/store.js";
import { importStixBundle } from "../worker/src/stix.js";

export async function loadFixture(name) {
  const content = await fs.readFile(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
  return JSON.parse(content);
}

export async function loadStore(fixtures = [["enterprise", "enterprise-attack.json"]]) {
  const store = new MemoryAttackStore();
  const imports = [];
  for (const [domain, fixture] of fixtures) {
    imports.push(await importStixBundle(store, domain, await loadFixture(fixture)));
  }
  return { store, imports };
}
