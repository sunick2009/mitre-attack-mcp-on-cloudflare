import assert from "node:assert/strict";
import test from "node:test";
import { estimateFreeTierUsage, formatCostEstimate } from "../worker/src/cost.js";

test("cost estimator reports usage inside the Cloudflare free tier", () => {
  const estimate = estimateFreeTierUsage({
    workerRequestsPerDay: 10_000,
    d1RowsReadPerDay: 500_000,
    d1RowsWrittenPerDay: 1_000,
    d1StorageBytes: 100 * 1024 * 1024,
    r2StorageBytesMonth: 200 * 1024 * 1024,
    r2ClassAOpsMonth: 1_000,
    r2ClassBOpsMonth: 10_000,
  });

  assert.equal(estimate.withinFreeTier, true);
  assert.match(formatCostEstimate(estimate), /overall: within-free-tier/);
});

test("cost estimator flags paid-tier review when a free limit is exceeded", () => {
  const estimate = estimateFreeTierUsage({
    workerRequestsPerDay: 100_001,
  });

  assert.equal(estimate.withinFreeTier, false);
  assert.match(formatCostEstimate(estimate), /review-paid-tier/);
  assert.match(formatCostEstimate(estimate), /workerRequestsPerDay: 100001\/100000/);
});
