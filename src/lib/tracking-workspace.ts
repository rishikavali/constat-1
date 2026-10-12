import { z } from "zod";
import { projectBase, required } from "./schema-fields";
import type { Database } from "./models";

export const trackingGroups = [
  "Machinery",
  "Attendance",
  "Materials",
  "Site Operations",
] as const;
export type TrackingGroup = (typeof trackingGroups)[number];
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
        z.object({ definitionId: required, group: z.enum(trackingGroups), hidden: z.boolean().optional() }),
      )
      .default([]),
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
    (item) => !settings.hiddenItems.includes(item.id),
  );
  const custom = settings.customItems.flatMap((item) => {
    const definition = db.customTrackingDefinitions.find(
      (row) => row.projectId === projectId && row.id === item.definitionId,
    );
    return definition && !item.hidden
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

export function loadTrackingDefaults(
  settings: TrackingWorkspace,
): TrackingWorkspace {
  return { ...settings, hiddenItems: [], updatedAt: new Date().toISOString() };
}
