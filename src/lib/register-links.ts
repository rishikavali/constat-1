export const labourRegisterLabel = "Daily labour count";

export function withRegisterSite(href: string, projectId: string) {
  if (!projectId) return href;
  const url = new URL(href, "https://constat.invalid");
  url.searchParams.set("reportSite", projectId);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function clearSiteRecordContext(params: URLSearchParams) {
  if (params.get("registerActivity") === "1") {
    for (const name of ["period", "from", "to"]) params.delete(name);
  }
  for (const name of ["reportSite", "reportDate", "rangeFrom", "rangeTo", "machineId", "employeeId",
    "itemId", "item", "material", "unit", "rate", "entry", "expense", "issue", "viewDate", "attendanceStatus", "record", "reportReturn", "registerActivity"]) {
    params.delete(name);
  }
}
