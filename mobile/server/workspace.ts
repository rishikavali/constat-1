import { createHash } from "node:crypto";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { metricParameters, type TrackingParameter } from "@/lib/custom-tracking";
import { defaultMetricConfiguration, type DefaultMetricId } from "@/lib/default-tracking";
import { isCalendarDay, kolkataDay } from "@/lib/dashboard-date-range";
import { earliestEntryDay } from "@/lib/entry-edit-window";
import { emptyDatabase, type Project as AppProject } from "@/lib/models";
import { customDefinitionFromRow, trackingWorkspaceFromRow } from "@/lib/supabase/operations";
import { readAllRows } from "@/lib/supabase/read-all";
import type { Database } from "@/lib/supabase/database.types";
import { employeeMetricIds, employeeViewMetricIds, permittedTrackingItems } from "@/lib/tracking-access";
import { expandWorkSheetGrant, WHOLE_WORK_SHEET } from "@/lib/whole-work-sheet-access";
import { sidebarTrackingGroups } from "@/lib/tracking-group-navigation";
import { siteTrackingWorkspace, workspaceTrackingItems } from "@/lib/tracking-workspace";
import { isWorkspaceSiteId } from "@/lib/workspace-access";
import type { DailyActivity, Definition, Metric, MetricGroup, Site, Startup, Workspace } from "../shared/contracts";
import { ApiError, dataOrThrow } from "./errors";
import type { StartupAuthDiagnostics } from "./startup-auth";

export type Client = SupabaseClient<Database>;
type TrackingWorkspace = Database["public"]["Tables"]["project_tracking_workspaces"]["Row"];
const projectColumns = "id,organization_id,name,site_name,location,description,start_date,status,created_at,updated_at,next_account_number,legacy_material_defaults";
type Project = Pick<Database["public"]["Tables"]["projects"]["Row"],
  "id" | "organization_id" | "name" | "site_name" | "location" | "description" | "start_date" | "status" |
  "created_at" | "updated_at" | "next_account_number" | "legacy_material_defaults"> & {
  project_tracking_workspaces?: TrackingWorkspace[] | TrackingWorkspace | null;
};
export type SiteContext = {
  site: Site; companyId: string; viewIds: readonly string[] | null; editIds: readonly string[] | null; viewWorkValues: boolean;
  trackingWorkspace?: TrackingWorkspace | null;
  project: AppProject;
};
const readableSiteStatuses = ["covered", "legacy", "completed", "history"];

async function siteAccess(client: Client, userId: string, siteId?: string, includeTracking = false,
  diagnostics?: StartupAuthDiagnostics): Promise<SiteContext[]> {
  const staffRecordingDay = earliestEntryDay(Date.now());
  const projectsRead: PromiseLike<Project[]> = siteId && includeTracking
    ? client.from("projects").select(`${projectColumns},project_tracking_workspaces!tracking_workspace_project(*)`)
      .eq("id", siteId).maybeSingle().then(result => {
        const project = dataOrThrow(result);
        return project ? [project] : [];
      })
    : readAllRows((from, to) => {
      const query = client.from("projects").select(projectColumns, { count: "exact" });
      return (siteId ? query.eq("id", siteId) : query).order("id").range(from, to);
    }).then(result => result.data);
  const [projects, memberships, assignments, selectedAccess] = await Promise.all([
    projectsRead,
    readAllRows((from, to) => {
      const page = client.from("organization_memberships")
        .select("id,organization_id,role,can_view_summaries", { count: "exact" }).eq("profile_id", userId)
        .eq("status", "approved").order("id").range(from, to);
      // readAllRows throws a generic Error, so capture the code here.
      return diagnostics ? page.then(result => {
        if (result.error) diagnostics.recordError("membership", result.error);
        return result;
      }) : page;
    }),
    readAllRows((from, to) => {
      const query = client.from("project_memberships")
        .select("id,project_id,organization_id,profile_id,status,tracking_view_metric_ids,tracking_metric_ids,view_work_values", { count: "exact" })
        .eq("profile_id", userId).eq("status", "active");
      return (siteId ? query.eq("project_id", siteId) : query).order("id").range(from, to);
    }),
    // The billing RPC enforces its own viewer check. Its result is used only
    // after the project, organization membership and assignment also match.
    siteId ? client.rpc("project_renewal_status", { target_project_id: siteId }) : undefined,
  ]);
  const roles = new Map(memberships.data.map(row => [row.organization_id, row]));

  async function resolve(project: Project): Promise<SiteContext | null> {
    const membership = roles.get(project.organization_id);
    const role = membership?.role;
    if (!role || (role !== "super_admin" && !assignments.data.some(row =>
      row.project_id === project.id && row.organization_id === project.organization_id))) return null;
    const result = selectedAccess ?? await client.rpc("project_renewal_status", { target_project_id: project.id });
    if (result.error?.code === "42501") return null;
    const access = dataOrThrow(result);
    if (!access || typeof access !== "object" || Array.isArray(access) ||
        !readableSiteStatuses.includes(String(access.access)) || access.deleting === true) return null;
    const companyId = project.organization_id;
    const admin = role === "super_admin";
    const viewWorkValues = admin || (membership.can_view_summaries && assignments.data.some(row =>
      row.project_id === project.id && row.organization_id === companyId && row.view_work_values));
    const viewIds = admin ? null : employeeViewMetricIds(assignments.data, companyId, project.id, userId);
    const editIds = admin ? null : employeeMetricIds(assignments.data, companyId, project.id, userId);
    const earliestDay = typeof access.reportingStart === "string" && isCalendarDay(access.reportingStart) ? access.reportingStart : null;
    const readOnly = access.canTrack !== true;
    const accessVersion = createHash("sha256").update(JSON.stringify([
      role, membership.can_view_summaries, viewWorkValues, readOnly, earliestDay,
      viewIds?.toSorted() ?? null, editIds?.toSorted() ?? null,
    ])).digest("base64url");
    const location = project.location?.trim() || project.site_name;
    const settings = project.project_tracking_workspaces;
    return {
      companyId,
      trackingWorkspace: Array.isArray(settings) ? settings[0] ?? null : settings,
      project: {
        id: project.id, companyId, name: project.name, siteName: project.site_name, location: project.location,
        description: project.description ?? "", startDate: project.start_date ?? "",
        status: project.status === "completed" ? "Completed" : project.status === "on_hold" ? "On Hold" : "Active",
        createdAt: project.created_at, updatedAt: project.updated_at, nextAccountNumber: project.next_account_number,
        legacyMaterialDefaults: project.legacy_material_defaults,
      },
      site: {
        id: project.id,
        name: location && location !== project.name ? project.name + " — " + location : project.name,
        role: admin ? "Super Admin" : membership?.can_view_summaries ? "Co-admin" : "Employee",
        canViewWorkValues: viewWorkValues,
        earliestDay, readOnly, accessVersion,
        earliestRecordingDay: admin ? earliestDay : earliestDay && earliestDay > staffRecordingDay ? earliestDay : staffRecordingDay,
        canViewStoresInventory: viewIds === null || viewIds.includes("store-items"),
        canCreateRecords: !readOnly && (editIds === null || editIds.some(id => id.startsWith("custom:") ||
          id === WHOLE_WORK_SHEET || ["attendance", "daily-machinery-usage", "diesel"].includes(id) || operationalMetrics.has(id))),
      },
      viewIds, editIds,
      viewWorkValues,
    };
  }

  // Bound parallel renewal status checks when a company has many sites.
  const accessible: SiteContext[] = [];
  for (let index = 0; index < projects.length; index += 8) {
    const batch = await Promise.all(projects.slice(index, index + 8).map(resolve));
    accessible.push(...batch.filter((site): site is SiteContext => site !== null));
  }
  return accessible;
}

type LoadActivity = (context: SiteContext, day: string) => Promise<DailyActivity>;

async function profileFor(client: Client, user: User): Promise<Workspace["profile"]> {
  const result = await client.from("profiles").select("full_name").eq("id", user.id).maybeSingle();
  return { id: user.id, name: dataOrThrow(result)?.full_name || user.email || "ConStat account", email: user.email ?? "" };
}

async function orderedSites(client: Client, user: User, diagnostics?: StartupAuthDiagnostics) {
  const contexts = await siteAccess(client, user.id, undefined, false, diagnostics);
  return contexts.sort((a, b) => a.site.name.localeCompare(b.site.name) || a.site.id.localeCompare(b.site.id));
}

async function namedSites(client: Client, contexts: SiteContext[]) {
  const companyIds = [...new Set(contexts.map(context => context.companyId))];
  if (!companyIds.length) return [];
  const { data } = await readAllRows((from, to) => client.from("organizations")
    .select("id,name", { count: "exact" }).in("id", companyIds).order("id").range(from, to));
  const names = new Map(data.map(row => [row.id, row.name]));
  return contexts.map(({ site, companyId }) => ({ ...site, companyName: names.get(companyId) }));
}

function defaultSite(contexts: SiteContext[]) {
  return contexts.find(context => !context.site.readOnly) ?? contexts[0];
}

export async function workspace(client: Client, user: User, initial?: { siteId: string; load: LoadActivity }): Promise<Workspace> {
  const [profile, contexts] = await Promise.all([profileFor(client, user), orderedSites(client, user)]);
  const today = kolkataDay();
  const selected = initial && (contexts.find(context => context.site.id === initial.siteId) ?? defaultSite(contexts));
  const [sites, activity] = await Promise.all([
    namedSites(client, contexts),
    selected && initial ? initial.load(selected, today).catch(() => undefined) : undefined,
  ]);
  return {
    profile, today, sites,
    ...(selected && activity ? { initialActivity: { siteId: selected.site.id, day: today, activity } } : {}),
  };
}

export async function startup(client: Client, user: User, hint: string | null, load: LoadActivity,
  diagnostics?: StartupAuthDiagnostics): Promise<Startup> {
  const today = kolkataDay();
  async function select() {
    const [saved] = hint && isWorkspaceSiteId(hint) ? await siteAccess(client, user.id, hint, true, diagnostics) : [];
    const contexts = saved ? [saved] : await orderedSites(client, user, diagnostics);
    const selected = saved ?? defaultSite(contexts);
    const [sites, activity] = await Promise.all([
      namedSites(client, contexts),
      selected ? load(selected, today).catch(() => undefined) : undefined,
    ]);
    return {
      site: sites.find(site => site.id === selected?.site.id) ?? null,
      activity,
      // An absent or outdated hint already required discovery. Reuse that list.
      sites: saved ? undefined : sites,
    };
  }
  const [profile, selection] = await Promise.all([profileFor(client, user), select()]);
  return { profile, today, ...selection };
}

export async function requireSite(client: Client, user: User, siteId: string, includeTracking = false) {
  if (!isWorkspaceSiteId(siteId)) throw new ApiError(404, "Site unavailable.");
  const [context] = await siteAccess(client, user.id, siteId, includeTracking);
  if (!context) throw new ApiError(403, "This site is unavailable for your account.", undefined, "site_unavailable");
  return context;
}

export function writable(context: SiteContext, metric: string) {
  return !context.site.readOnly && (context.editIds === null || context.editIds.includes(metric));
}

export function requireDay(context: SiteContext, day: string | null) {
  if (!day || !isCalendarDay(day) || day > kolkataDay() || (context.site.earliestDay && day < context.site.earliestDay)) {
    throw new ApiError(400, "Choose a date within this site’s available history.");
  }
  return day;
}

export async function readTracking(client: Client, context: SiteContext) {
  const projectId = context.site.id;
  const wholeWorkSheet = context.viewIds?.includes(WHOLE_WORK_SHEET) ?? false;
  const permittedCustomIds = wholeWorkSheet ? undefined
    : context.viewIds?.filter(id => id.startsWith("custom:")).map(id => id.slice(7)).filter(isWorkspaceSiteId);
  const [settings, definitions] = await Promise.all([
    context.trackingWorkspace === undefined
      ? client.from("project_tracking_workspaces").select("*")
        .eq("organization_id", context.companyId).eq("project_id", projectId).maybeSingle()
      : { data: context.trackingWorkspace, error: null },
    !permittedCustomIds || permittedCustomIds.length ? readAllRows((from, to) => {
      const query = client.from("custom_tracking_definitions").select("*", { count: "exact" })
        .eq("organization_id", context.companyId).eq("project_id", projectId);
      return (permittedCustomIds ? query.in("id", permittedCustomIds) : query).order("id").range(from, to);
    }) : { data: [] },
  ]);
  const db = emptyDatabase();
  db.projects = [context.project];
  const stored = dataOrThrow(settings);
  if (stored) db.trackingWorkspaces = [trackingWorkspaceFromRow(stored)];
  db.customTrackingDefinitions = definitions.data.map(customDefinitionFromRow);
  const access: SiteContext = {
    ...context,
    viewIds: expandWorkSheetGrant(context.viewIds, db, projectId, wholeWorkSheet),
    editIds: expandWorkSheetGrant(context.editIds, db, projectId, wholeWorkSheet),
  };
  const items = permittedTrackingItems(workspaceTrackingItems(db, projectId), access.viewIds);
  return { db, items, access };
}

export function fieldDefinition(parameters: TrackingParameter[], version = 1): Definition {
  return { version, fields: parameters.map(({ id, name, dataType, unit, required, choices, sourceMetricId }) =>
    ({ id, name, dataType, unit, required, choices, sourceMetricId })) };
}

export const referenceMetrics = new Set(["machinery", "employees", "non-technical-employees", "stores"]);
export const operationalMetrics = new Set<string>([
  "steel", "cement", "fine-aggregate", "coarse-aggregate", "accounts", "issues", "stores", "daily-work-notes", "work-log", "labour",
]);

export async function metricGroups(client: Client, context: SiteContext): Promise<MetricGroup[]> {
  const { db, access } = await readTracking(client, context);
  const projectId = context.site.id;
  const settings = siteTrackingWorkspace(db, projectId);
  return sidebarTrackingGroups(db, projectId, access.viewIds, false).flatMap(({ id, name, items }) => {
    const metrics = items.flatMap((item): Metric[] => {
      if (item.id.startsWith("custom:")) {
        const definition = db.customTrackingDefinitions.find(row => row.id === item.id.slice(7));
        if (!definition) return [];
        return [{
          id: item.id, name: item.label,
          screen: definition.metricRole === "register" ? "reference" : "records",
          definition: fieldDefinition(metricParameters(definition), definition.version),
          earlierDefinitions: (definition.configurationVersions ?? []).map(version => fieldDefinition(metricParameters(version), version.version)),
        }];
      }
      const config = defaultMetricConfiguration(db, projectId, item.id as DefaultMetricId);
      const inventory = item.id === "stores" && (access.viewIds === null || access.viewIds.includes("store-items"));
      const inventoryOnly = inventory && access.viewIds !== null && !access.viewIds.includes("stores");
      return [{
        id: item.id, name: item.label, inventory: inventory || undefined,
        screen: item.id === "daily-machinery-usage" ? "machinery-usage"
          : item.id === "attendance" || item.id === "diesel" ? item.id
          : inventoryOnly ? "reference" : operationalMetrics.has(item.id) ? "records" : referenceMetrics.has(item.id) ? "reference" : "later",
        definition: fieldDefinition(config.parameters, config.version),
        earlierDefinitions: (settings.defaultMetricVersions ?? []).filter(version => version.id === item.id)
          .map(version => fieldDefinition(version.parameters, version.version)),
      }];
    });
    return metrics.length ? [{ id, name, metrics }] : [];
  });
}
