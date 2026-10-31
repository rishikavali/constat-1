import type { WorkspaceProject } from "./supabase/workspace";

export type SiteDirectoryTab = "active" | "completed";

export function sitesInTab(projects: WorkspaceProject[], tab: SiteDirectoryTab) {
  return projects.filter((project) =>
    tab === "completed" ? project.status === "completed" : project.status !== "completed",
  );
}

export function searchSites(projects: WorkspaceProject[], query: string) {
  const term = query.trim().toLocaleLowerCase();
  if (!term) return projects;
  return projects.filter((project) =>
    project.name.toLocaleLowerCase().includes(term) ||
    project.location.toLocaleLowerCase().includes(term),
  );
}

export function siteDirectoryPage(length: number, requestedPage: number, pageSize: number) {
  return Math.max(0, Math.min(requestedPage, Math.max(0, Math.ceil(length / pageSize) - 1)));
}
