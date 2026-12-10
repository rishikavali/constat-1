import type { Collection, Database } from "./models";
import type { CustomTrackingDefinition } from "./custom-tracking";
import { registersFirst } from "./tracking-group-navigation";
import {
  siteTrackingWorkspace,
  trackingGroups,
  trackingItems,
  workspaceTrackingGroups,
  siteDefaultItems,
  type TrackingWorkspace,
} from "./tracking-workspace";

export type TrackingTarget = { kind: "metric" | "group"; id: string };
export type TrackingDeletionPlan = {
  label: string;
  recordCount: number;
  signature: string;
  details: string;
};
export type ManagedMetric = {
  id: string;
  label: string;
  group: string;
  href: string;
  hidden: boolean;
  definition?: CustomTrackingDefinition;
};
export function trackingLayout(db: Database, projectId: string) {
  const settings = siteTrackingWorkspace(db, projectId);
  const groups = workspaceTrackingGroups(settings)
    .filter((group) => !group.deleted)
    .map((group) => ({
      ...group,
      items: registersFirst(db, projectId, [
        ...siteDefaultItems(db, projectId, settings)
          .filter(
            (item) =>
              !("retired" in item) &&
              item.group === group.id &&
              !(settings.deletedItems ?? []).includes(item.id),
          )
          .map((item): ManagedMetric => ({
            ...item,
            hidden: settings.hiddenItems.includes(item.id),
          })),
        ...db.customTrackingDefinitions
          .filter((row) => row.projectId === projectId)
          .flatMap((definition): ManagedMetric[] => {
            const placement = settings.customItems.find(
              (item) => item.definitionId === definition.id,
            );
            return (placement?.group ?? "Site Operations") === group.id
              ? [
                  {
                    id: `custom:${definition.id}`,
                    label: definition.name,
                    group: group.id,
                    href: `/custom-tracking/${encodeURIComponent(definition.id)}`,
                    hidden: !placement || !!placement.hidden,
                    definition,
                  },
                ]
              : [];
          }),
      ]),
    }));
  return {
    settings,
    groups,
    active: groups.filter((group) => !group.hidden),
    removedGroups: groups.filter((group) => group.hidden),
    removedMetrics: groups
      .filter((group) => !group.hidden)
      .flatMap((group) => group.items.filter((item) => item.hidden)),
  };
}
export function setMetricRemoved(
  settings: TrackingWorkspace,
  item: ManagedMetric,
  hidden: boolean,
): TrackingWorkspace {
  return item.definition
    ? {
        ...settings,
        customItems: settings.customItems.some(
          (row) => row.definitionId === item.definition!.id,
        )
          ? settings.customItems.map((row) =>
              row.definitionId === item.definition!.id
                ? { ...row, group: item.group, hidden }
                : row,
            )
          : [
              ...settings.customItems,
              { definitionId: item.definition.id, group: item.group, hidden },
            ],
      }
    : {
        ...settings,
        hiddenItems: hidden
          ? [
              ...new Set([
                ...settings.hiddenItems,
                item.id as TrackingWorkspace["hiddenItems"][number],
              ]),
            ]
          : settings.hiddenItems.filter((id) => id !== item.id),
      };
}
export function restoreTrackingMetric(
  db: Database,
  projectId: string,
  item: ManagedMetric,
) {
  const layout = trackingLayout(db, projectId);
  let settings = layout.settings;
  const parent = layout.removedGroups.find((group) => group.id === item.group);
  if (parent) {
    for (const sibling of parent.items)
      settings = setMetricRemoved(settings, sibling, sibling.id !== item.id);
    settings = {
      ...settings,
      hiddenGroups: (settings.hiddenGroups ?? []).filter(
        (id) => id !== parent.id,
      ),
    };
  }
  return setMetricRemoved(settings, item, false);
}

// Fixed per-site datasets. Inventory has no independent records of its own.
const datasets: Partial<
  Record<(typeof trackingItems)[number]["id"], Collection[]>
> = {
  diesel: ["diesel"],
  machinery: ["machines", "diesel"],
  employees: ["employees", "attendance"],
  "non-technical-employees": ["employees", "attendance"],
  cement: ["transactions"],
  "fine-aggregate": ["transactions"],
  "coarse-aggregate": ["transactions"],
  attendance: ["attendance"],
  labour: ["labour"],
  materials: ["transactions"],
  inventory: [],
  steel: ["transactions"],
  concrete: ["concrete"],
  stores: ["storeItems", "storeUsage"],
  work: ["workActivities", "workLogs"],
  accounts: ["accounts"],
  issues: ["issues"],
};
function deletionSelection(
  db: Database,
  projectId: string,
  target: TrackingTarget,
) {
  const layout = trackingLayout(db, projectId);
  const group = layout.groups.find((row) => row.id === target.id);
  const metric = layout.groups
    .flatMap((row) => row.items)
    .find((row) => row.id === target.id);
  const selected =
    target.kind === "group"
      ? group?.hidden
        ? group.items
        : null
      : metric &&
          (metric.hidden ||
            layout.removedGroups.some((row) => row.id === metric.group))
        ? [metric]
        : null;
  if (!selected)
    throw new Error(
      "Remove this item from the active layout before permanently deleting it.",
    );
  const builtinIds =
    selected.filter((item) => !item.definition).map((item) => item.id);
  const definitionIds = selected.flatMap((item) =>
    item.definition ? [item.definition.id] : [],
  );
  const rows = new Map<Collection, Set<string>>();
  const add = (key: Collection, id: string) => {
    if (!rows.has(key)) rows.set(key, new Set());
    rows.get(key)!.add(id);
  };
  for (const id of builtinIds)
    for (const key of datasets[id as keyof typeof datasets] ?? []) {
      for (const row of db[key])
        if (
          "projectId" in row &&
          row.projectId === projectId &&
          (!["steel", "cement", "fine-aggregate", "coarse-aggregate"].includes(
            id,
          ) ||
            key !== "transactions" ||
            ("material" in row &&
              row.material ===
                (
                  {
                    steel: "Steel",
                    cement: "Cement",
                    "fine-aggregate": "Fine Aggregate",
                    "coarse-aggregate": "Coarse Aggregate",
                  } as Record<string, string>
                )[id])) &&
          (!["employees", "non-technical-employees"].includes(id) ||
            !["employees", "attendance"].includes(key) ||
            db.employees.some(
              (employee) =>
                employee.projectId === projectId &&
                employee.id ===
                  (key === "employees"
                    ? row.id
                    : "employeeId" in row
                      ? row.employeeId
                      : "") &&
                (employee.employeeType ?? "Technical") ===
                  (id === "employees" ? "Technical" : "Non-Technical"),
            )) &&
          (id !== "accounts" ||
            key !== "accounts" ||
            ("type" in row && row.type === "Expense"))
        )
          add(key, row.id);
    }
  const machineIds = new Set([
    ...db.machines.filter(r => r.projectId === projectId).map(r => r.id),
    ...db.defaultTrackingEntries.filter(r => r.projectId === projectId && r.metricId === "machinery").map(r => r.id),
  ]);
  const employeeIds = new Set([
    ...db.employees.filter(r => r.projectId === projectId && builtinIds.includes((r.employeeType ?? "Technical") === "Technical" ? "employees" : "non-technical-employees")).map(r => r.id),
    ...db.defaultTrackingEntries.filter(r => r.projectId === projectId && ["employees", "non-technical-employees"].includes(r.metricId) && builtinIds.includes(r.metricId)).map(r => r.id),
  ]);
  for (const row of db.defaultTrackingEntries) {
    if (row.projectId !== projectId) continue;
    if (builtinIds.includes(row.metricId) ||
        (builtinIds.includes("machinery") && row.metricId === "diesel" && machineIds.has(row.values.machineId)) ||
        (row.metricId === "attendance" && employeeIds.has(row.values.employeeId))) {
      add("defaultTrackingEntries", row.id);
    }
  }
  for (const row of db.customTrackingDefinitions)
    if (row.projectId === projectId && definitionIds.includes(row.id))
      add("customTrackingDefinitions", row.id);
  for (const row of db.customTrackingEntries)
    if (row.projectId === projectId && definitionIds.includes(row.definitionId))
      add("customTrackingEntries", row.id);
  const signature = JSON.stringify({
    settings: layout.settings,
    target,
    rows: [...rows]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, ids]) => [
        key,
        db[key]
          .filter((row) => ids.has(row.id))
          .map((row) => [row.id, JSON.stringify(row)])
          .sort(),
      ]),
  });
  const details = [
    "All associated records and setup items listed for this selection will be erased for this site only. This cannot be undone. Audit metadata is kept without recorded values.",
    builtinIds.includes("machinery")
      ? "Machinery and its diesel entries will be erased; machinery references on reports will be cleared."
      : "",
    builtinIds.includes("employees")
      ? "Technical employee details and their attendance will be erased."
      : "",
    builtinIds.includes("stores")
      ? "Store items and usage will be erased; store references on reports will be cleared."
      : "",
    builtinIds.includes("inventory") && !builtinIds.includes("materials")
      ? "Inventory has no independent records. Its source Material Log records will be kept."
      : "",
    builtinIds.includes("steel") && !builtinIds.includes("materials")
      ? "Only this material’s receipts and consumption entries will be erased."
      : "",
    builtinIds.length ||
    (target.kind === "group" &&
      trackingGroups.some((name) => name === target.id))
      ? "Default templates can be added again with Reset to defaults, but erased data will not return."
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  return {
    ...layout,
    selected,
    builtinIds,
    definitionIds,
    rows,
    plan: {
      label: target.kind === "group" ? group!.name : metric!.label,
      signature,
      details,
      recordCount: [...rows]
        .filter(([key]) => key !== "customTrackingDefinitions")
        .reduce((sum, [, ids]) => sum + ids.size, 0),
    },
  };
}
export function trackingDeletionPlan(
  db: Database,
  projectId: string,
  target: TrackingTarget,
): TrackingDeletionPlan {
  return deletionSelection(db, projectId, target).plan;
}
export function deleteTrackingSelection(
  db: Database,
  projectId: string,
  target: TrackingTarget,
  signature: string,
): Database {
  const selected = deletionSelection(db, projectId, target);
  if (selected.plan.signature !== signature)
    throw new Error(
      "These records or settings changed. Review permanent deletion again.",
    );
  const next = structuredClone(db);
  for (const [key, ids] of selected.rows)
    (next[key] as Array<{ id: string }>) = (
      next[key] as Array<{ id: string }>
    ).filter((row) => !ids.has(row.id));
  if (selected.builtinIds.includes("machinery"))
    for (const row of next.issues)
      if (row.projectId === projectId) row.machineId = "";
  if (selected.builtinIds.includes("stores"))
    for (const row of next.issues)
      if (row.projectId === projectId) row.storeItemId = "";
  const defaultGroup =
    target.kind === "group" &&
    trackingGroups.some((name) => name === target.id);
  const settings: TrackingWorkspace = {
    ...selected.settings,
    defaultMetricOverrides: (selected.settings.defaultMetricOverrides ?? []).filter(row => !selected.builtinIds.includes(row.id)),
    defaultGroupOverrides: (selected.settings.defaultGroupOverrides ?? []).filter(row => target.kind !== "group" || row.id !== target.id),
    groups: (selected.settings.groups ?? []).filter(
      (group) => target.kind !== "group" || group.id !== target.id,
    ),
    customItems: selected.settings.customItems.filter(
      (item) => !selected.definitionIds.includes(item.definitionId),
    ),
    hiddenItems: [
      ...new Set([...selected.settings.hiddenItems, ...selected.builtinIds]),
    ] as TrackingWorkspace["hiddenItems"],
    deletedItems: [
      ...new Set([
        ...(selected.settings.deletedItems ?? []),
        ...selected.builtinIds,
      ]),
    ] as TrackingWorkspace["deletedItems"],
    hiddenGroups:
      target.kind === "group" && !defaultGroup
        ? (selected.settings.hiddenGroups ?? []).filter(
            (id) => id !== target.id,
          )
        : selected.settings.hiddenGroups,
    deletedGroups: defaultGroup
      ? ([
          ...new Set([...(selected.settings.deletedGroups ?? []), target.id]),
        ] as TrackingWorkspace["deletedGroups"])
      : selected.settings.deletedGroups,
    updatedAt: new Date().toISOString(),
  };
  next.trackingWorkspaces = [
    ...next.trackingWorkspaces.filter((row) => row.projectId !== projectId),
    settings,
  ];
  return next;
}
