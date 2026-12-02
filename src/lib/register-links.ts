export function withRegisterSite(href: string, projectId: string) {
  if (!projectId) return href;
  const url = new URL(href, "https://constat.invalid");
  url.searchParams.set("reportSite", projectId);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function clearSiteRecordContext(params: URLSearchParams) {
  for (const name of ["reportSite", "reportDate", "rangeFrom", "rangeTo", "machineId", "employeeId",
    "itemId", "item", "material", "unit", "rate", "entry", "expense", "issue", "viewDate", "record"]) {
    params.delete(name);
  }
}
