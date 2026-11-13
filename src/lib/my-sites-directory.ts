export type SiteDirectoryTab = "active" | "completed";

export function sitesInTab<T extends { status: string }>(projects: T[], tab: SiteDirectoryTab) {
  return projects.filter((project) =>
    tab === "completed" ? project.status.toLowerCase() === "completed" : project.status.toLowerCase() !== "completed",
  );
}

export function searchSites<T extends { name: string; location: string }>(projects: T[], query: string) {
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
