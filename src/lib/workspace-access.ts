export const workspaceEntry = "/workspace";

export const summaryAccessHelp = "Co-admins can also view dashboards and summaries for the sites and tracking areas they can access.";

export function employeeAccessLevel(enabled: boolean) {
  return enabled ? "Co-admin" : "Employee";
}

export function isSummaryRoute(path: string) {
  return path === "/dashboard" || path.startsWith("/dashboard/") || path === "/inventory" ||
    path === "/tracking-groups" || path.startsWith("/tracking-groups/") ||
    path === "/work-activities" || path.startsWith("/work-activities/");
}

export function workspaceHome(canViewSummaries: boolean) {
  return canViewSummaries ? "/dashboard" : "/on-site";
}

export function workspaceAccessFallback(reason: "summary" | "user-management", linked = new URLSearchParams()) {
  const params = new URLSearchParams(linked);
  params.set("access", reason);
  return `/on-site?${params}`;
}

export function isWorkspaceSiteId(id: string | null): id is string {
  return id !== null && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id);
}
