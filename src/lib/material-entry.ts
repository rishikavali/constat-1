import type { MaterialTransaction } from "./models";

/** Hidden receipt drafts must not become consumption metadata. Existing metadata is historical. */
export function materialEntryPayload(
  values: Record<string, unknown>,
  existing?: MaterialTransaction,
) {
  const data = {
    ...values,
    area: existing?.area ?? "",
    legacyAreaMissing: existing?.legacyAreaMissing ?? false,
    // Vehicle is no longer edited in the compact form, but remains part of history.
    vehicle: existing?.vehicle ?? values.vehicle ?? "",
  };
  if (values.type === "Consumed") {
    return {
      ...data,
      supplier: existing?.supplier ?? "",
      reference: existing?.reference ?? "",
      vehicle: existing?.vehicle ?? "",
    };
  }
  return data;
}
