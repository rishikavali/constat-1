import { isCalendarDay } from "./dashboard-date-range";

export function reportDateStorageKey(mode: string, actorId: string, siteId: string) {
  return `constat.daily-report-date.v1.${mode}.${actorId}.${siteId}`;
}

export function storedReportDate(storage: Pick<Storage, "getItem">, key: string, today: string) {
  try {
    const saved = storage.getItem(key);
    return saved && isCalendarDay(saved) ? saved : today;
  } catch {
    return today;
  }
}

export function dashboardReportHref(siteId: string, date: string, path: "/dashboard" | "/on-site" = "/dashboard", activityOpen = false) {
  const params = new URLSearchParams({ tab: "daily-report", reportSite: siteId, reportDate: date });
  if (activityOpen) params.set("registerActivity", "1");
  return `${path}?${params}`;
}

export function dailyReportPreviewHref(siteId: string, date: string) {
  const params = new URLSearchParams({ reportSite: siteId, reportDate: date });
  return `/data?${params}#reports`;
}

export function datedWorkItemHref(href: string, siteId: string, date: string) {
  const [path, query = ""] = href.split("?");
  const params = new URLSearchParams(query);
  params.set("reportSite", siteId);
  params.set("reportDate", date);
  return `${path}?${params}`;
}

export function reportLinkedDate(params: Pick<URLSearchParams, "get">, siteId: string) {
  const date = params.get("reportDate");
  return params.get("reportSite") === siteId && date && isCalendarDay(date) ? date : null;
}

export function dailyRecordHref(path: string, siteId: string, date: string, query?: Record<string, string>) {
  const params = new URLSearchParams({ period: "Custom", from: date, to: date, ...query });
  return datedWorkItemHref(`${path}?${params}`, siteId, date);
}
