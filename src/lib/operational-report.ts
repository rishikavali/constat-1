export type ReportCell = string | number;
export type ReportMeasure = { label: string; quantity: number; unit?: string; currency?: boolean; key?: string };
export type ReportSection = {
  title?: string;
  columns: string[];
  rows: ReportCell[][];
  totals?: ReportCell[][];
};
export type OperationalReport = {
  title: string;
  site: string;
  period: string;
  filters?: { label: string; value: string }[];
  recordCount?: number;
  sections: ReportSection[];
};

export function reportRows(report: OperationalReport) {
  const heading: ReportCell[][] = [[report.title], ["Site", report.site], ["Period", report.period]];
  for (const filter of report.filters ?? []) heading.push([filter.label, filter.value]);
  if (report.recordCount !== undefined) heading.push(["Matching records", report.recordCount]);
  return [...heading, ...report.sections.flatMap(section => [
    [], ...(section.title ? [[section.title]] : []), section.columns,
    ...section.rows, ...(section.totals ?? []),
  ])];
}

export function csvReport(report: OperationalReport) {
  const escaped = (cell: ReportCell) => {
    const text = String(cell);
    // Spreadsheet apps may evaluate formula markers after leading whitespace.
    const safe = typeof cell === "string" && /^(?:[\t\r\n]|\s*[=+\-@＝＋－＠])/u.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return "\uFEFF" + reportRows(report).map(row => row.map(escaped).join(",")).join("\r\n") + "\r\n";
}
