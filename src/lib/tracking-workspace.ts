import { z } from "zod";
import { projectBase, required } from "./schema-fields";
import type { Database } from "./models";

export const trackingGroups = [
  "Machinery",
  "Attendance",
  "Materials",
  "Site Operations",
] as const;
// Default names remain their original identifiers; custom groups use stable IDs.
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
  {
    id: "employees",
    label: "Technical Employees",
    group: "Attendance",
    href: "/employees",
  },
  {
    id: "attendance",
    label: "Daily Attendance",
    group: "Attendance",
    href: "/attendance",
  },
  {
    id: "labour",
    label: "Labour Attendance",
    group: "Attendance",
    href: "/labour",
  },
  {
    id: "materials",
    label: "Material Log",
    group: "Materials",
    href: "/materials",
  },
  {
    id: "inventory",
    label: "Inventory",
    group: "Materials",
    href: "/inventory",
  },
  {
    id: "steel",
    label: "Steel Consumption",
    group: "Materials",
    href: "/steel",
  },
  {
    id: "concrete",
    label: "Concrete Consumption",
    group: "Materials",
    href: "/concrete",
  },
  { id: "stores", label: "Stores", group: "Site Operations", href: "/stores" },
  { id: "work", label: "Daily Work", group: "Site Operations", href: "/work" },
  {
    id: "accounts",
    label: "Site Accounts",
    group: "Site Operations",
    href: "/accounts",
  },
  {
    id: "issues",
    label: "Reports / Issues",
    group: "Site Operations",
    href: "/issues",
  },
] as const;
export const trackingWorkspaceSchema = z
  .object({
    ...projectBase,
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
    if ((row.deletedItems ?? []).some((id) => !row.hiddenItems.includes(id)) ||
        (row.deletedGroups ?? []).some((id) => !(row.hiddenGroups ?? []).includes(id)))
      ctx.addIssue({code: "custom", message: "Permanently removed templates must stay out of the active layout.", path: ["deletedItems"]});
    const groups = row.groups ?? [];
    const names = [
      ...trackingGroups,
      "Dashboard",
      "Site Settings",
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

export function siteTrackingWorkspace(
  db: Database,
  projectId: string,
): TrackingWorkspace {
  return (
    db.trackingWorkspaces.find((row) => row.projectId === projectId) ?? {
      id: projectId,
      projectId,
      hiddenItems: [],
      customItems: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
  );
}

export function workspaceTrackingItems(db: Database, projectId: string) {
  const settings = siteTrackingWorkspace(db, projectId);
  const builtins = trackingItems.filter(
    (item) =>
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
      !(settings.hiddenGroups ?? []).includes(item.group) &&
      !(settings.deletedGroups ?? []).some((id) => id === item.group)
      ? [
          {
            id: `custom:${definition.id}`,
            label: definition.name,
            group: item.group,
            href: `/custom-tracking/${encodeURIComponent(definition.id)}`,
          },
        ]
      : [];
  });
  return [...builtins, ...custom];
}

export function workspaceTrackingGroups(settings: TrackingWorkspace) {
  return [
    ...trackingGroups.map((name) => ({
      id: name,
      name,
      description: "",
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
  return {
    ...settings,
    hiddenItems: [],
    deletedItems: [],
    deletedGroups: [],
    customItems: settings.customItems.map((item) =>
      (settings.hiddenGroups ?? []).includes(item.group) &&
      trackingGroups.some((name) => name === item.group)
        ? { ...item, hidden: true }
        : item,
    ),
    hiddenGroups: (settings.hiddenGroups ?? []).filter(
      (id) => !trackingGroups.some((name) => name === id),
    ),
    updatedAt: new Date().toISOString(),
  };
}
