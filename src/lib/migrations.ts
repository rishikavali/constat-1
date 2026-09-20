import { z } from "zod";
// Preserve historical records without inventing a receipt or a steel usage area.
// Legacy gaps are visibly labeled and must be completed when the record is edited.
export function migrateDatabase(input: unknown): unknown {
  let current = input;
  if (
    current &&
    typeof current === "object" &&
    "version" in current &&
    current.version === 1
  ) {
    const old = z
      .object({
        version: z.literal(1),
        diesel: z.array(z.record(z.string(), z.unknown())),
        transactions: z.array(z.record(z.string(), z.unknown())),
      })
      .passthrough()
      .parse(current);
    current = {
      ...old,
      version: 2,
      diesel: old.diesel.map((r) => ({
        ...r,
        billPhoto: "",
        legacyMissingBill: true,
      })),
      transactions: old.transactions.map((r) => ({
        ...r,
        area: "",
        legacyAreaMissing: r.material === "Steel" && r.type === "Consumed",
      })),
      storeItems: [],
      storeUsage: [],
      workActivities: [],
      workLogs: [],
      accountCategories: [],
      accounts: [],
      issues: [],
      concrete: [],
    };
  }
  if (
    current &&
    typeof current === "object" &&
    "version" in current &&
    current.version === 2
  )
    return {
      ...current,
      version: 3,
      customTrackingDefinitions: [],
      customTrackingEntries: [],
    };
  return current;
}
