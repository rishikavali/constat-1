"use client";

import { csvReport, reportRows, type OperationalReport, type ReportCell } from "@/lib/operational-report";

export type ReportFormat = "pdf" | "xlsx" | "csv";

function filename(title: string) {
  return title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "constat-report";
}

function saveFile(blob: Blob, name: string) {
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export function printReport(report: OperationalReport, popup = window.open("", "_blank", "popup")) {
  if (!popup) throw new Error("Allow pop-ups for ConStat to print this report.");
  popup.opener = null;
  const doc = popup.document;
  doc.body.replaceChildren();
  doc.title = report.title;
  doc.documentElement.lang = "en";
  const style = doc.createElement("style");
  style.textContent = `
    body { color: #111; font: 14px/1.45 system-ui, sans-serif; margin: 24px; }
    h1 { margin: 0 0 8px; font-size: 24px; }
    h2 { margin: 20px 0 8px; font-size: 16px; }
    p { margin: 0 0 4px; }
    table { width: 100%; margin: 12px 0; border-collapse: collapse; table-layout: auto; }
    th, td { padding: 8px; border-bottom: 1px solid #bbb; text-align: left;
      white-space: pre-wrap; overflow-wrap: anywhere; }
    thead th { background: #f2f2f2; overflow-wrap: break-word; }
    .report-total { font-weight: 600; }
    .report-total th { font-weight: inherit; }
    tr { break-inside: avoid; }
    h2 { break-after: avoid; }
    button { margin-top: 8px; padding: 8px 12px; }
    @page { margin: 12mm; }
    @media print {
      button { display: none; }
      body { margin: 0; }
      th, td { padding-block: 6px; }
      .report-ending { break-inside: avoid; }
    }
  `;
  doc.head.append(style);
  const addText = (parent: HTMLElement, tag: string, text: ReportCell) => {
    const node = doc.createElement(tag);
    node.textContent = String(text);
    parent.append(node);
    return node;
  };
  addText(doc.body, "h1", report.title);
  addText(doc.body, "p", `Site: ${report.site}`);
  addText(doc.body, "p", `Period: ${report.period}`);
  for (const filter of report.filters ?? []) addText(doc.body, "p", `${filter.label}: ${filter.value}`);
  if (report.recordCount !== undefined) addText(doc.body, "p", `Matching records: ${report.recordCount}`);
  for (const section of report.sections) {
    if (section.title) addText(doc.body, "h2", section.title);
    const table = doc.createElement("table");
    const heading = table.createTHead().insertRow();
    section.columns.forEach(label => addText(heading, "th", label));
    const body = table.createTBody();
    const ending = section.totals?.length ? table.createTBody() : null;
    if (ending) ending.className = "report-ending";
    for (const [index, row] of section.rows.entries()) {
      const group = ending && index === section.rows.length - 1 ? ending : body;
      const line = group.insertRow();
      row.forEach(cell => addText(line, "td", cell));
    }
    if (!section.rows.length) {
      const message = body.insertRow().insertCell();
      message.colSpan = section.columns.length;
      message.textContent = "No matching records";
    }
    if (ending && section.totals) {
      for (const row of section.totals) {
        const line = ending.insertRow();
        line.className = "report-total";
        let labelSpan = 1;
        while (labelSpan < row.length && row[labelSpan] === "") labelSpan++;
        const label = addText(line, "th", row[0] ?? "");
        label.setAttribute("scope", "row");
        label.setAttribute("colspan", String(labelSpan));
        row.slice(labelSpan).forEach(cell => addText(line, "td", cell));
      }
    }
    doc.body.append(table);
  }
  const print = addText(doc.body, "button", "Print / Save as PDF");
  print.addEventListener("click", () => popup.print());
  popup.focus();
  // Keep the report available in the opened window after cancelling print.
  popup.requestAnimationFrame(() => popup.print());
}

export async function exportReport(report: OperationalReport, format: ReportFormat, printWindow?: Window, signal?: AbortSignal) {
  if (signal?.aborted) return;
  const name = filename(report.title);
  if (format === "csv") {
    saveFile(new Blob([csvReport(report)], { type: "text/csv;charset=utf-8" }), `${name}.csv`);
  } else if (format === "xlsx") {
    const { default: excel } = await import("write-excel-file/browser");
    const cells = reportRows(report).map(row => row.map(value => typeof value === "string" ? { type: String, value } : value));
    const file = await excel(cells, { sheet: "Records" }).toBlob();
    if (!signal?.aborted) saveFile(file, `${name}.xlsx`);
  } else {
    printReport(report, printWindow);
  }
}
