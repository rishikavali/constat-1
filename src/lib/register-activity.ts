import type { Database } from "./models";
import { registerReportData, type RegisterReportContext } from "./site-register-data";
import { siteReportOptions, type SiteReportOption } from "./site-reports";
import { trackingItems } from "./tracking-workspace";

// Skip On site records, undated lists, and aggregate or alternate routes.
const excluded = new Set([
  "attendance", "labour", "daily-work-notes", "daily-machinery-usage", "machinery", "materials", "earlier-work-sheets",
]);

export function registerActivityOptions(db: Database, projectId: string, viewIds: readonly string[] | null) {
  return siteReportOptions(db, projectId, viewIds, false)
    .filter(option => option.dates === "range" && !excluded.has(option.id));
}

export function registerActivityRows(context: RegisterReportContext, date: string, options: readonly SiteReportOption[]) {
  const { viewIds } = context;
  const range = { from: date, to: date, filterId: "" };
  const count = (id: string) => new Set(registerReportData(context, id, range).tables
    .flatMap(table => table.records.filter(row => row.date === date).map(row => row.id))).size;

  return options.flatMap(({ id, title }) => {
    const query: Record<string, string> = {};
    let entries = count(id);
    if (id === "work-log" && (viewIds === null || viewIds.includes("work-log"))) {
      const earlier = count("earlier-work-sheets");
      if (earlier && !entries) query.tab = "earlier";
      entries += earlier;
    }
    if (id === "store-usage") query.tab = "usage";
    const item = trackingItems.find(item => item.id === (id === "store-usage" ? "stores" : id));
    const path = item?.href ?? (id.startsWith("custom:") ? `/custom-tracking/${encodeURIComponent(id.slice(7))}` : "");
    return entries && path ? [{ id, title, path, query, entries }] : [];
  });
}
