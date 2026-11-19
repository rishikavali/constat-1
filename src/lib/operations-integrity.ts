import { Database } from "./models";
import { validateMetricEntry } from "./custom-tracking";
export const projectCollections = [
  "machines",
  "diesel",
  "employees",
  "attendance",
  "labour",
  "transactions",
  "storeItems",
  "storeUsage",
  "workActivities",
  "workLogs",
  "accountCategories",
  "accounts",
  "issues",
  "concrete",
  "customTrackingDefinitions",
  "customTrackingEntries",
  "workItemRateEvents",
  "trackingWorkspaces",
  "defaultTrackingEntries",
] as const;
export function validateOperations(db: Database) {
  for (const rate of db.workItemRateEvents) {
    const definition = db.customTrackingDefinitions.find(row => row.id === rate.definitionId && row.projectId === rate.projectId);
    if (!definition) throw new Error("Work rate must belong to a work item on this site.");
  }
  for (const settings of db.trackingWorkspaces) {
    for (const item of settings.customItems) {
      if (!db.customTrackingDefinitions.some((row) => row.id === item.definitionId && row.projectId === settings.projectId))
        throw new Error("Choose a custom metric belonging to this site.");
    }
  }
  const sameProject = (
    rows: { id: string; projectId: string }[],
    id: string,
    projectId: string,
  ) => rows.some((r) => r.id === id && r.projectId === projectId);
  const unique = (keys: string[], message: string) => {
    if (new Set(keys).size !== keys.length) throw new Error(message);
  };
  unique(
    db.storeUsage.map((r) => `${r.projectId}:${r.storeItemId}:${r.date}`),
    "Store usage already exists for this item and date. Edit the existing record.",
  );
  unique(
    db.accounts.map((r) => `${r.projectId}:${r.entryNumber}`),
    "Account entry numbers must be unique within each project.",
  );
  for (const key of ["accountCategories", "workActivities"] as const)
    unique(
      db[key].map((r) => `${r.projectId}:${r.name.toLowerCase()}`),
      "This configuration name already exists in the project.",
    );
  unique(
    db.customTrackingDefinitions.map(
      (r) => `${r.projectId}:${r.name.toLowerCase()}`,
    ),
    "This custom tracking name already exists in the project.",
  );
  unique(
    db.customTrackingEntries.filter((entry) => entry.values === undefined).map(
      (r) => `${r.projectId}:${r.definitionId}:${r.date}`,
    ),
    "A value already exists for this parameter and date. Edit the existing record.",
  );
  for (const r of db.storeUsage) {
    if (!sameProject(db.storeItems, r.storeItemId, r.projectId))
      throw new Error("Store item must belong to the selected project.");
    const item = db.storeItems.find((i) => i.id === r.storeItemId)!;
    if (r.used === "Yes" && r.quantity !== null && item.totalQuantity === 0)
      throw new Error("This item has no owned inventory available.");
    if (r.quantity !== null && r.quantity > item.totalQuantity)
      throw new Error(
        `Only ${item.totalQuantity} ${item.unit} of ${item.name} are owned. Usage cannot exceed inventory, and inventory cannot be reduced below recorded usage.`,
      );
  }
  for (const r of db.workLogs)
    if (!sameProject(db.workActivities, r.activityId, r.projectId))
      throw new Error("Work activity must belong to the selected project.");
  for (const r of db.accounts)
    if (r.categoryId && !sameProject(db.accountCategories, r.categoryId, r.projectId))
      throw new Error("Account category must belong to the selected project.");
  for (const r of db.issues) {
    if (r.machineId && !sameProject(db.machines, r.machineId, r.projectId))
      throw new Error("Related machine must belong to this project.");
    if (
      r.storeItemId &&
      !sameProject(db.storeItems, r.storeItemId, r.projectId)
    )
      throw new Error("Related store item must belong to this project.");
  }
  for (const entry of db.customTrackingEntries) {
    const definition = db.customTrackingDefinitions.find(
      (row) =>
        row.id === entry.definitionId && row.projectId === entry.projectId,
    );
    if (!definition)
      throw new Error(
        "Custom tracking definition must belong to the selected project.",
      );
    validateMetricEntry(definition, entry, false);
  }
}
