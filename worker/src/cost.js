export const FREE_LIMITS = {
  workerRequestsPerDay: 100_000,
  d1RowsReadPerDay: 5_000_000,
  d1RowsWrittenPerDay: 100_000,
  d1StorageBytes: 5 * 1024 * 1024 * 1024,
  r2StorageBytesMonth: 10 * 1024 * 1024 * 1024,
  r2ClassAOpsMonth: 1_000_000,
  r2ClassBOpsMonth: 10_000_000,
};

export function estimateFreeTierUsage(input) {
  const usage = {
    workerRequestsPerDay: input.workerRequestsPerDay ?? 0,
    d1RowsReadPerDay: input.d1RowsReadPerDay ?? 0,
    d1RowsWrittenPerDay: input.d1RowsWrittenPerDay ?? 0,
    d1StorageBytes: input.d1StorageBytes ?? 0,
    r2StorageBytesMonth: input.r2StorageBytesMonth ?? 0,
    r2ClassAOpsMonth: input.r2ClassAOpsMonth ?? 0,
    r2ClassBOpsMonth: input.r2ClassBOpsMonth ?? 0,
  };

  const dimensions = Object.entries(usage).map(([key, value]) => {
    const freeLimit = FREE_LIMITS[key];
    return {
      key,
      value,
      freeLimit,
      utilization: freeLimit === 0 ? 0 : value / freeLimit,
      withinFreeTier: value <= freeLimit,
    };
  });

  return {
    dimensions,
    withinFreeTier: dimensions.every((dimension) => dimension.withinFreeTier),
  };
}

export function formatCostEstimate(estimate) {
  const lines = estimate.dimensions.map((dimension) => {
    const percent = Math.round(dimension.utilization * 100);
    const status = dimension.withinFreeTier ? "within-free-tier" : "exceeds-free-tier";
    return `${dimension.key}: ${dimension.value}/${dimension.freeLimit} (${percent}%) ${status}`;
  });
  return [`overall: ${estimate.withinFreeTier ? "within-free-tier" : "review-paid-tier"}`, ...lines].join("\n");
}
