import assert from "node:assert/strict";
import test from "node:test";
import { loadStore } from "./helpers.mjs";
import { callTool, listTools } from "../worker/src/tools.js";

test("exposes the first 15 Cloudflare core tools", () => {
  assert.deepEqual(
    listTools().map((tool) => tool.name),
    [
      "get_object_by_attack_id",
      "get_object_by_stix_id",
      "get_objects_by_name",
      "get_objects_by_content",
      "get_stix_type",
      "get_attack_id",
      "get_name",
      "get_groups_by_alias",
      "get_techniques_used_by_group",
      "get_software_used_by_group",
      "get_groups_using_technique",
      "get_software_using_technique",
      "get_all_techniques",
      "get_all_groups",
      "generate_layer",
    ],
  );
});

test("lookup tools match the legacy Python text shape", async () => {
  const { store } = await loadStore();

  assert.equal(
    await callTool(store, "get_object_by_attack_id", {
      attack_id: "G0001",
      stix_type: "intrusion-set",
    }),
    'Name: Alpha Group\nID: G0001\nSTIX ID: intrusion-set--alpha\nAliases: ["Alpha","Example Alpha"]',
  );
  assert.equal(
    await callTool(store, "get_object_by_stix_id", {
      stix_id: "attack-pattern--powershell",
    }),
    "Name: PowerShell\nID: T1059.001\nSTIX ID: attack-pattern--powershell",
  );
  assert.equal(
    await callTool(store, "get_stix_type", {
      stix_id: "attack-pattern--powershell",
    }),
    "STIX Type: attack-pattern",
  );
  assert.equal(
    await callTool(store, "get_attack_id", {
      stix_id: "attack-pattern--powershell",
    }),
    "ATT&CK ID: T1059.001",
  );
  assert.equal(
    await callTool(store, "get_name", {
      stix_id: "attack-pattern--powershell",
    }),
    "Name: PowerShell",
  );
});

test("search and alias tools return expected formatted objects", async () => {
  const { store } = await loadStore();

  assert.match(
    await callTool(store, "get_objects_by_name", {
      name: "PowerShell",
      stix_type: "attack-pattern",
    }),
    /ID: T1059\.001/,
  );
  assert.match(
    await callTool(store, "get_objects_by_content", {
      content: "malicious attachment",
      object_type: "attack-pattern",
      include_description: true,
    }),
    /Description: Adversaries may send spearphishing emails/,
  );
  assert.match(
    await callTool(store, "get_groups_by_alias", { alias: "Alpha" }),
    /Name: Alpha Group/,
  );
});

test("relationship tools map group, software and technique usage", async () => {
  const { store } = await loadStore();

  assert.match(
    await callTool(store, "get_techniques_used_by_group", {
      group_stix_id: "intrusion-set--alpha",
    }),
    /ID: T1566\.001/,
  );
  assert.match(
    await callTool(store, "get_software_used_by_group", {
      group_stix_id: "intrusion-set--alpha",
    }),
    /Name: AlphaWare/,
  );
  assert.match(
    await callTool(store, "get_groups_using_technique", {
      technique_stix_id: "attack-pattern--spearphishing",
    }),
    /Name: Alpha Group/,
  );
  assert.match(
    await callTool(store, "get_software_using_technique", {
      technique_stix_id: "attack-pattern--powershell",
    }),
    /Name: AlphaWare/,
  );
});

test("collection tools return active enterprise objects", async () => {
  const { store } = await loadStore();

  assert.match(await callTool(store, "get_all_techniques"), /ID: T1059\.001/);
  assert.match(await callTool(store, "get_all_groups"), /ID: G0001/);
});

test("generate_layer creates ATT&CK Navigator layer JSON from D1-style relationships", async () => {
  const { store } = await loadStore();
  const result = await callTool(store, "generate_layer", {
    attack_id: "G0001",
    score: 42,
  });
  const layer = JSON.parse(result);

  assert.equal(layer.domain, "enterprise-attack");
  assert.deepEqual(layer.techniques, [{ techniqueID: "T1566.001", score: 42 }]);
});

test("tools accept mobile and ICS domains", async () => {
  const { store } = await loadStore([
    ["enterprise", "enterprise-attack.json"],
    ["mobile", "mobile-attack.json"],
    ["ics", "ics-attack.json"],
  ]);

  assert.match(
    await callTool(store, "get_all_techniques", { domain: "mobile" }),
    /ID: T1513/,
  );
  assert.match(await callTool(store, "get_all_techniques", { domain: "ics" }), /ID: T0813/);
});
