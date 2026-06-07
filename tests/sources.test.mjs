import assert from "node:assert/strict";
import test from "node:test";
import {
  stixSnapshotFileName,
  stixSnapshotPath,
  stixSnapshotUrl,
} from "../worker/src/mitre-sources.js";

test("MITRE snapshot helpers resolve stable GitHub raw paths", () => {
  assert.equal(
    stixSnapshotPath("enterprise"),
    "enterprise-attack/enterprise-attack.json",
  );
  assert.equal(stixSnapshotFileName("mobile"), "mobile-attack.json");
  assert.equal(
    stixSnapshotUrl("ics"),
    "https://raw.githubusercontent.com/mitre-attack/attack-stix-data/master/ics-attack/ics-attack.json",
  );
});
