import { z } from "zod";
import { projectBase, required } from "./schema-fields";
import type { Database } from "./models";
import { trackingParameterSchema } from "./custom-tracking";
import { isWorkItem } from "./work-sheet";
import catalog from "./default-tracking-catalog.json";

export const trackingGroups = [
  "Machinery",
  "Attendance",
  "Materials",
  "Accounts",
  "Daily Work",
  "Work Diary",
  "Site Operations",
] as const;
// Work Diary was briefly a built-in group. Keep its ID valid for sites that
// placed other metrics there, but it is no longer loaded as a default group.
export const defaultTrackingGroups = trackingGroups.filter(
  (id): id is Exclude<(typeof trackingGroups)[number], "Work Diary"> => id !== "Work Diary",
);
// The former Attendance ID stays stable so existing custom placements and preferences survive.
export const trackingGroupName = (id: string) =>
  id === "Attendance" ? "Workforce" : id === "Daily Work" ? "Work Log" : id;
export type TrackingGroup = string;
export const trackingGroupSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  name: required.max(100),
  description: z.string().trim().max(2000).default(""),
});
export type SiteTrackingGroup = z.infer<typeof trackingGroupSchema>;
// Only existing, functional record screens can be added to the workspace.
export const trackingItems = [
  { id: "diesel", label: "Diesel Log", group: "Machinery", href: "/diesel" },
  {
    id: "machinery",
    label: "Machinery",
    group: "Machinery",
    href: "/machinery",
  },
  { id: "daily-machinery-usage", label: "Machinery Usage", group: "Machinery", href: "/daily-machinery-usage" },
  {
    id: "employees",
    label: "Technical Employees",
    group: "Attendance",
    href: "/employees",
  },
  {
    id: "non-technical-employees",
    label: "Non-Technical Employees",
    group: "Attendance",
    href: "/non-technical-employees",
  },
  {
    id: "attendance",
    label: "Daily Attendance",
    group: "Attendance",
    href: "/attendance",
  },
  {
    id: "labour",
    label: "Labour Count / Day",
    group: "Attendance",
    href: "/labour",
  },
  {
    id: "materials",
    retired: true,
    label: "Material Log",
    group: "Materials",
    href: "/materials",
  },
  {
    id: "inventory",
    retired: true,
    label: "Inventory",
    group: "Materials",
    href: "/inventory",
  },
  {
    id: "steel",
    label: "Steel",
    group: "Materials",
    href: "/steel",
  },
  {
    id: "concrete",
    retired: true,
    label: "Concrete Consumption",
    group: "Materials",
    href: "/concrete",
  },
  { id: "cement", label: "Cement", group: "Materials", href: "/cement" },
  {
    id: "fine-aggregate",
    label: "Fine Aggregate",
    group: "Materials",
    href: "/fine-aggregate",
  },
  {
    id: "coarse-aggregate",
    label: "Coarse Aggregate",
    group: "Materials",
    href: "/coarse-aggregate",
  },
  { id: "stores", label: "Stores", group: "Site Operations", href: "/stores" },
  // Keep the stable template for old records and configuration versions only.
  { id: "work", legacyOnly: true, label: "Daily Work", group: "Daily Work", href: "/work" },
  { id: "work-log", label: "Work Sheet", group: "Daily Work", href: "/work-log" },
  { id: "daily-work-notes", label: "Work Diary", group: "Daily Work", href: "/daily-work-notes" },
  {
    id: "accounts",
    label: "Daily Expenses",
    group: "Accounts",
    href: "/accounts",
  },
  {
    id: "issues",
    label: "Site issues",
    group: "Site Operations",
    href: "/issues",
  },
] as const;
export const defaultMetricOverrideSchema = z.object({
  id: z.enum(trackingItems.filter((item) => !("retired" in item)).map((item) => item.id)),
  name: required,
  description: z.string().trim().max(2000).default(""),
  group: required,
  parameters: z.array(trackingParameterSchema).min(1).max(50),
  version: z.number().int().positive().optional(),
}).superRefine((metric, ctx) => {
  if (new Set(metric.parameters.map(p => p.id)).size !== metric.parameters.length ||
      new Set(metric.parameters.map(p => p.name.toLowerCase())).size !== metric.parameters.length)
    ctx.addIssue({code:"custom",message:"Field names and IDs must be unique.",path:["parameters"]});
});
export type DefaultMetricOverride = z.infer<typeof defaultMetricOverrideSchema>;
export const trackingWorkspaceSchema = z
  .object({
    ...projectBase,
    // Keep Postgres precision for optimistic saves; never use a client clock.
    serverUpdatedAt: z.string().optional(),
    defaultsVersion: z.literal(2).optional(),
    defaultGroupOverrides: z.array(trackingGroupSchema.extend({id:z.enum(trackingGroups)})).max(7).optional(),
    defaultMetricOverrides: z.array(defaultMetricOverrideSchema).max(17).optional(),
    defaultMetricVersions: z.array(defaultMetricOverrideSchema).optional(),
    hiddenItems: z
      .array(z.enum(trackingItems.map((item) => item.id)))
      .default([]),
    customItems: z
      .array(
        z.object({
          definitionId: required,
          group: required,
          hidden: z.boolean().optional(),
        }),
      )
      .max(200)
      .default([]),
    groups: z.array(trackingGroupSchema).max(50).optional(),
    hiddenGroups: z.array(required).optional(),
    deletedItems: z
      .array(z.enum(trackingItems.map((item) => item.id)))
      .optional(),
    deletedGroups: z.array(z.enum(trackingGroups)).optional(),
  })
  .superRefine((row, ctx) => {
    if (row.id !== row.projectId)
      ctx.addIssue({
        code: "custom",
        message: "Workspace settings must belong to this site.",
        path: ["id"],
      });
    if (
      new Set(row.hiddenItems).size !== row.hiddenItems.length ||
      new Set(row.customItems.map((item) => item.definitionId)).size !==
        row.customItems.length
    )
      ctx.addIssue({
        code: "custom",
        message: "Tracking items cannot be duplicated.",
        path: ["customItems"],
      });
    if (
      (row.deletedItems ?? []).some((id) => !row.hiddenItems.includes(id)) ||
      (row.deletedGroups ?? []).some(
        (id) => !(row.hiddenGroups ?? []).includes(id),
      )
    )
      ctx.addIssue({
        code: "custom",
        message:
          "Permanently removed templates must stay out of the active layout.",
        path: ["deletedItems"],
      });
    const groups = row.groups ?? [];
    const names = [
      ...trackingGroups.map(id => row.defaultGroupOverrides?.find(g => g.id === id)?.name ?? trackingGroupName(id)),
      "Dashboard",
      "Site Settings",
      "Settings",
      ...groups.map((group) => group.name),
    ].map((name) => name.toLowerCase());
    const ids = [...trackingGroups, ...groups.map((group) => group.id)];
    if (
      new Set(names).size !== names.length ||
      new Set(ids).size !== ids.length
    )
      ctx.addIssue({
        code: "custom",
        message: "Choose a unique tracking group name and ID.",
        path: ["groups"],
      });
    if (
      row.customItems.some((item) => !ids.includes(item.group)) ||
      (row.defaultMetricOverrides ?? []).some((item) => !ids.includes(item.group) || (row.deletedGroups ?? []).some(id => id === item.group)) ||
      new Set((row.defaultMetricOverrides ?? []).map(item => item.id)).size !== (row.defaultMetricOverrides ?? []).length ||
      new Set((row.defaultGroupOverrides ?? []).map(item => item.id)).size !== (row.defaultGroupOverrides ?? []).length ||
      (row.hiddenGroups ?? []).some((id) => !ids.includes(id)) ||
      new Set(row.hiddenGroups).size !== (row.hiddenGroups ?? []).length
    )
      ctx.addIssue({
        code: "custom",
        message: "Choose a tracking group belonging to this site.",
        path: ["groups"],
      });
  });
export type TrackingWorkspace = z.infer<typeof trackingWorkspaceSchema>;

// Preserve group/metric IDs and recorded definitions while projecting the
// current default names. A legacy diary group survives when it has other content.
export function correctWorkDiaryHierarchy(settings: TrackingWorkspace): TrackingWorkspace {
  const legacyHasContent = settings.customItems.some(item => item.group === "Work Diary") ||
    (settings.defaultMetricOverrides ?? []).some(item => item.id !== "daily-work-notes" && item.group === "Work Diary");
  const legacyHidden = (settings.hiddenGroups ?? []).includes("Work Diary");
  const legacyDeleted = (settings.deletedGroups ?? []).includes("Work Diary");
  const diary = settings.defaultMetricOverrides?.find(item => item.id === "daily-work-notes");
  const previousDiaryGroup = diary?.group ?? "Work Diary";
  const diaryParentHidden = previousDiaryGroup !== "Daily Work" && (settings.hiddenGroups ?? []).includes(previousDiaryGroup);
  const diaryParentDeleted = previousDiaryGroup !== "Daily Work" && (settings.deletedGroups ?? []).includes(previousDiaryGroup as typeof trackingGroups[number]);
  const needsDiaryMove = !!diary && (diary.group !== "Daily Work" || diary.name === "Daily Work Notes");
  const needsGroupRename = (settings.defaultGroupOverrides ?? []).some(group =>
    group.id === "Daily Work" && group.name === "Daily Work");
  const needsBoqRename = (settings.defaultMetricOverrides ?? []).some(item =>
    item.id === "work-log" && (item.name === "Work Log" || item.name === "BOQ Sheet"));
  const needsCleanup = !legacyHasContent && (
    legacyHidden || legacyDeleted || (settings.defaultGroupOverrides ?? []).some(group => group.id === "Work Diary")
  );
  const needsHide = diaryParentHidden && !settings.hiddenItems.includes("daily-work-notes");
  const needsDelete = diaryParentDeleted && !(settings.deletedItems ?? []).includes("daily-work-notes");
  if (!needsDiaryMove && !needsCleanup && !needsHide && !needsDelete && !needsGroupRename && !needsBoqRename) return settings;
  return {
    ...settings,
    defaultMetricOverrides: settings.defaultMetricOverrides?.map(item => item.id === "daily-work-notes" && needsDiaryMove
      ? { ...item, group: "Daily Work", name: item.name === "Daily Work Notes" ? "Work Diary" : item.name }
      : item.id === "work-log" && (item.name === "Work Log" || item.name === "BOQ Sheet") ? { ...item, name: "Work Sheet" } : item),
    hiddenItems: needsHide || needsDelete
      ? [...new Set([...settings.hiddenItems, "daily-work-notes" as const])]
      : settings.hiddenItems,
    deletedItems: needsDelete
      ? [...new Set([...(settings.deletedItems ?? []), "daily-work-notes" as const])]
      : settings.deletedItems,
    hiddenGroups: legacyHasContent ? settings.hiddenGroups : settings.hiddenGroups?.filter(id => id !== "Work Diary"),
    deletedGroups: legacyHasContent ? settings.deletedGroups : settings.deletedGroups?.filter(id => id !== "Work Diary"),
    defaultGroupOverrides: (legacyHasContent ? settings.defaultGroupOverrides : settings.defaultGroupOverrides?.filter(group => group.id !== "Work Diary"))
      ?.map(group => group.id === "Daily Work" && group.name === "Daily Work" ? { ...group, name: "Work Log" } : group),
  };
}

// One-time compatibility mapping: never changes custom placements or operational records.
export function upgradeTrackingWorkspace(
  settings: TrackingWorkspace,
): TrackingWorkspace {
  if (settings.defaultsVersion === 2) return correctWorkDiaryHierarchy(settings);
  const hiddenItems = new Set(settings.hiddenItems);
  const deletedItems = new Set(settings.deletedItems ?? []);
  for (const [oldId, added] of [
    ["employees", ["non-technical-employees"]],
    ["materials", ["cement", "fine-aggregate", "coarse-aggregate"]],
  ] as const) {
    if (hiddenItems.has(oldId)) for (const id of added) hiddenItems.add(id);
    if (deletedItems.has(oldId))
      for (const id of added) {
        deletedItems.add(id);
        hiddenItems.add(id);
      }
  }
  const hiddenGroups = new Set(settings.hiddenGroups ?? []);
  const deletedGroups = new Set<NonNullable<TrackingWorkspace["deletedGroups"]>[number]>(settings.deletedGroups ?? []);
  for (const id of ["Accounts", "Daily Work"] as const) {
    if (hiddenGroups.has("Site Operations")) hiddenGroups.add(id);
    if (deletedGroups.has("Site Operations")) {
      deletedGroups.add(id);
      hiddenGroups.add(id);
    }
  }
  return correctWorkDiaryHierarchy({
    ...settings,
    defaultsVersion: 2,
    hiddenItems: [...hiddenItems],
    deletedItems: [...deletedItems],
    hiddenGroups: [...hiddenGroups],
    deletedGroups: [...deletedGroups],
  });
}

export function siteTrackingWorkspace(
  db: Database,
  projectId: string,
): TrackingWorkspace {
  return upgradeTrackingWorkspace(
    db.trackingWorkspaces.find((row) => row.projectId === projectId) ?? {
      id: projectId,
      projectId,
      defaultsVersion: 2,
      hiddenItems: [],
      customItems: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  );
}

export function configuredDefaultItems(settings: TrackingWorkspace) {
  settings = correctWorkDiaryHierarchy(settings);
  return trackingItems.map(item => {
    const override = settings.defaultMetricOverrides?.find(row => row.id === item.id);
    const savedName = override?.name ?? item.label;
    return { ...item, label: item.id === "issues" && savedName === "Reports / Issues" ? "Site issues" : savedName, group: override?.group ?? item.group,
      description: override?.description ?? "" };
  });
}
export const legacyMaterialIds = ["steel", "cement", "fine-aggregate", "coarse-aggregate"] as const;
export function isLegacyMaterial(id: string): id is typeof legacyMaterialIds[number] {
  return legacyMaterialIds.some(material => material === id);
}
export function siteUsesLegacyMaterials(db: Database, projectId: string) {
  // Older local backups and sites loaded before the migration have no flag.
  return db.projects.find(project => project.id === projectId)?.legacyMaterialDefaults !== false;
}
export function siteDefaultItems(db: Database, projectId: string, settings = siteTrackingWorkspace(db, projectId)) {
  const legacyMaterials = siteUsesLegacyMaterials(db, projectId);
  return configuredDefaultItems(settings).filter(item => legacyMaterials || !isLegacyMaterial(item.id));
}
export function workspaceTrackingItems(db: Database, projectId: string) {
  const settings = siteTrackingWorkspace(db, projectId);
  const builtins = siteDefaultItems(db, projectId, settings).filter(
    (item) =>
      !("retired" in item) &&
      !("legacyOnly" in item) &&
      !settings.hiddenItems.includes(item.id) &&
      !(settings.hiddenGroups ?? []).includes(item.group) &&
      !(settings.deletedItems ?? []).includes(item.id) &&
      !(settings.deletedGroups ?? []).some((id) => id === item.group),
  );
  const custom = settings.customItems.flatMap((item) => {
    const definition = db.customTrackingDefinitions.find(
      (row) => row.projectId === projectId && row.id === item.definitionId,
    );
    return definition &&
      !item.hidden &&
      (definition.status === "Active" || !isWorkItem(definition)) &&
      !(settings.hiddenGroups ?? []).includes(item.group) &&
      !(settings.deletedGroups ?? []).some((id) => id === item.group)
      ? [
          {
            id: `custom:${definition.id}`,
            label: definition.name,
            group: item.group,
            href: isWorkItem(definition)
              ? `/work-log?item=${encodeURIComponent(definition.id)}`
              : `/custom-tracking/${encodeURIComponent(definition.id)}`,
          },
        ]
      : [];
  });
  return [...builtins, ...custom];
}

export function workspaceTrackingGroups(settings: TrackingWorkspace) {
  settings = correctWorkDiaryHierarchy(settings);
  const legacyHasContent = settings.customItems.some(item => item.group === "Work Diary") ||
    (settings.defaultMetricOverrides ?? []).some(item => item.id !== "daily-work-notes" && item.group === "Work Diary");
  return [
    ...trackingGroups.filter(id => id !== "Work Diary" || legacyHasContent).map((name) => ({
      id: name,
      name: settings.defaultGroupOverrides?.find(row => row.id === name)?.name ?? trackingGroupName(name),
      description: settings.defaultGroupOverrides?.find(row => row.id === name)?.description ?? "",
      custom: false,
    })),
    ...(settings.groups ?? []).map((group) => ({ ...group, custom: true })),
  ].map((group) => ({
    ...group,
    hidden:
      (settings.hiddenGroups ?? []).includes(group.id) ||
      (settings.deletedGroups ?? []).some((id) => id === group.id),
    deleted: (settings.deletedGroups ?? []).some((id) => id === group.id),
  }));
}

export function loadTrackingDefaults(
  settings: TrackingWorkspace,
): TrackingWorkspace {
  settings = correctWorkDiaryHierarchy(settings);
  return {
    ...settings,
    defaultsVersion: 2,
    defaultGroupOverrides: [],
    defaultMetricOverrides: (settings.defaultMetricOverrides ?? []).flatMap(config => {
      if (config.id === "work") return [config];
      const original = catalog[config.id as keyof typeof catalog];
      const extra = config.parameters.filter(p => !original.parameters.some(core => core.id === p.id));
      const item = trackingItems.find(item => item.id === config.id)!;
      return extra.length ? [{...config,name:item.label,description:original.description,group:item.group,
        parameters:[...(original.parameters as typeof config.parameters),...extra]}] : [];
    }),
    hiddenItems: settings.hiddenItems.filter((id) =>
      trackingItems.some((item) => item.id === id && "retired" in item),
    ),
    deletedItems: (settings.deletedItems ?? []).filter((id) =>
      trackingItems.some((item) => item.id === id && "retired" in item),
    ),
    deletedGroups: (settings.deletedGroups ?? []).filter(id => !defaultTrackingGroups.some(group => group === id)),
    customItems: settings.customItems.map((item) =>
      (settings.hiddenGroups ?? []).includes(item.group) &&
      defaultTrackingGroups.some((name) => name === item.group)
        ? { ...item, hidden: true }
        : item,
    ),
    hiddenGroups: (settings.hiddenGroups ?? []).filter(
      (id) => !defaultTrackingGroups.some((name) => name === id),
    ),
    updatedAt: new Date().toISOString(),
  };
}

// Default templates are virtual: their IDs and saved configuration already exist.
// Loading them changes only visibility, including the soft-removal state.
export function missingTrackingDefaults(settings: TrackingWorkspace) {
  settings = correctWorkDiaryHierarchy(settings);
  const hiddenGroups = new Set(settings.hiddenGroups ?? []);
  const deletedGroups = new Set(settings.deletedGroups ?? []);
  const hiddenItems = new Set(settings.hiddenItems);
  const deletedItems = new Set(settings.deletedItems ?? []);
  const defaultGroups = new Set<string>(defaultTrackingGroups);
  const availableItems = trackingItems.filter(item => !("retired" in item) && !("legacyOnly" in item));
  const movedFromRemovedCustomGroup = availableItems.filter(item => {
    const group = settings.defaultMetricOverrides?.find(override => override.id === item.id)?.group;
    return !!group && !defaultGroups.has(group) && hiddenGroups.has(group);
  }).map(item => item.id);
  return {
    groups: defaultTrackingGroups.filter(id => deletedGroups.has(id)),
    restoredGroups: defaultTrackingGroups.filter(id => hiddenGroups.has(id) && !deletedGroups.has(id)),
    items: availableItems.filter(item => deletedItems.has(item.id)).map(item => item.id),
    restoredItems: availableItems.filter(item =>
      !deletedItems.has(item.id) && (hiddenItems.has(item.id) || movedFromRemovedCustomGroup.includes(item.id)),
    ).map(item => item.id),
    movedFromRemovedCustomGroup,
  };
}

export function addMissingTrackingDefaults(settings: TrackingWorkspace): TrackingWorkspace {
  settings = correctWorkDiaryHierarchy(settings);
  const missing = missingTrackingDefaults(settings);
  const groups = new Set<string>([...missing.groups, ...missing.restoredGroups]);
  const items = new Set<string>([...missing.items, ...missing.restoredItems]);
  const moved = new Set<string>(missing.movedFromRemovedCustomGroup);
  return {
    ...settings,
    deletedGroups: (settings.deletedGroups ?? []).filter((id) => !groups.has(id)),
    hiddenGroups: (settings.hiddenGroups ?? []).filter((id) => !groups.has(id)),
    deletedItems: (settings.deletedItems ?? []).filter((id) => !items.has(id)),
    hiddenItems: settings.hiddenItems.filter((id) => !items.has(id)),
    // A removed default parent must not also reactivate its custom children.
    customItems: settings.customItems.map(item => groups.has(item.group) ? { ...item, hidden: true } : item),
    // Keep names, fields and units; only move a default out of a removed custom group.
    defaultMetricOverrides: settings.defaultMetricOverrides?.map(override =>
      moved.has(override.id)
        ? { ...override, group: trackingItems.find(item => item.id === override.id)!.group }
        : override,
    ),
  };
}

export type TrackingDefaultsResetAction = {
  id: string;
  name: string;
  action: "Add" | "Restore";
  kind: "group" | "metric";
  destination?: string;
};

export function trackingDefaultsResetPlan(db: Database, projectId: string) {
  const settings = siteTrackingWorkspace(db, projectId);
  const restored = resetTrackingMetricsToDefaults(db, projectId);
  const currentGroups = workspaceTrackingGroups(settings);
  const nextGroups = workspaceTrackingGroups(restored);
  const customGroupIds = new Set((settings.groups ?? []).map(group => group.id));
  const activeGroup = (groups: typeof currentGroups, id: string) =>
    groups.some(group => group.id === id && !group.hidden);
  const activeBuiltin = (workspace: TrackingWorkspace, groups: typeof currentGroups, id: string) => {
    const item = configuredDefaultItems(workspace).find(row => row.id === id);
    return !!item && !workspace.hiddenItems.includes(item.id) && activeGroup(groups, item.group);
  };
  const restoreOrAdd: TrackingDefaultsResetAction[] = [
    ...defaultTrackingGroups.filter(id => !activeGroup(currentGroups, id) && activeGroup(nextGroups, id)).map(id => ({
      id,
      name: currentGroups.find(group => group.id === id)?.name ?? trackingGroupName(id),
      action: (settings.deletedGroups ?? []).includes(id) ? "Add" as const : "Restore" as const,
      kind: "group" as const,
    })),
    ...siteDefaultItems(db, projectId, settings)
      .filter(item => !("retired" in item) && !("legacyOnly" in item))
      .filter(item => (!activeBuiltin(settings, currentGroups, item.id) || customGroupIds.has(item.group)) &&
        activeBuiltin(restored, nextGroups, item.id))
      .map(item => ({
        id: item.id,
        name: item.label,
        action: (settings.deletedItems ?? []).includes(item.id) ? "Add" as const : "Restore" as const,
        kind: "metric" as const,
        ...(customGroupIds.has(item.group) ? {
          destination: nextGroups.find(group => group.id === trackingItems.find(defaultItem => defaultItem.id === item.id)?.group)?.name,
        } : {}),
      })),
  ];
  const removeGroups = currentGroups.filter(group => group.custom && !group.hidden)
    .map(group => ({ id: group.id, name: group.name }));
  const remove = workspaceTrackingItems(db, projectId)
    .filter(item => item.id.startsWith("custom:"))
    .map(item => ({ id: item.id.slice("custom:".length), name: item.label }));
  return { removeGroups, remove, restoreOrAdd };
}

export function resetTrackingMetricsToDefaults(db: Database, projectId: string): TrackingWorkspace {
  const settings = siteTrackingWorkspace(db, projectId);
  const activeCustomMetrics = new Set(workspaceTrackingItems(db, projectId)
    .filter(item => item.id.startsWith("custom:"))
    .map(item => item.id.slice("custom:".length)));
  const customGroupIds = new Set((settings.groups ?? []).map(group => group.id));
  const activeCustomGroups = (settings.groups ?? [])
    .filter(group => !(settings.hiddenGroups ?? []).includes(group.id))
    .map(group => group.id);
  const restored = addMissingTrackingDefaults(settings);
  return {
    ...restored,
    hiddenGroups: [...new Set([...(restored.hiddenGroups ?? []), ...activeCustomGroups])],
    customItems: restored.customItems.map(item =>
      activeCustomMetrics.has(item.definitionId) ? { ...item, hidden: true } : item),
    // A built-in can be configured inside a custom group. Keep its stable ID,
    // fields and history while returning it to its built-in parent.
    defaultMetricOverrides: restored.defaultMetricOverrides?.map(item => customGroupIds.has(item.group)
      ? { ...item, group: trackingItems.find(defaultItem => defaultItem.id === item.id)!.group }
      : item),
  };
}
