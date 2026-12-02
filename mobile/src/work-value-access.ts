import type { Site } from "../shared/contracts";

export function canShowWorkValues(site: Site) {
  return (site.role === "Super Admin" || site.role === "Co-admin") && site.canViewWorkValues === true;
}

export function removeHiddenWorkValues(path: string, data: unknown, allowedSites: ReadonlySet<string>) {
  const site = /^\/v1\/sites\/([^/]+)\/records\/entry\?/.exec(path)?.[1];
  if (!site || allowedSites.has(site) || !data || typeof data !== "object" || !("individualValue" in data)) return data;
  const { individualValue: _removed, ...record } = data;
  return record;
}
