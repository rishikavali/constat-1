"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ChevronDown, Download } from "lucide-react";
import { createContext, isValidElement, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { displayDate } from "@/lib/format";
import { csvReport, reportRows, type OperationalReport, type ReportCell, type ReportSection } from "@/lib/operational-report";
import { useReportingPeriod } from "./reporting-period";

type RegisterReport = { title?: string; period?: string; totals?: ReportCell[][] };
export type RegisterReportOptions = RegisterReport | false;

const RegisterReportContext = createContext<{
  site: string;
  header: { title: string; dated: boolean } | null;
  setHeader: (header: { title: string; dated: boolean }) => void;
  target: HTMLDivElement | null;
  setTarget: (target: HTMLDivElement | null) => void;
} | null>(null);

export function RegisterReportProvider({ site, children }: { site: string; children: ReactNode }) {
  const [header, setHeader] = useState<{ title: string; dated: boolean } | null>(null);
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  return <RegisterReportContext.Provider value={{ site, header, setHeader, target, setTarget }}>{children}</RegisterReportContext.Provider>;
}

export function useRegisterReport() {
  return useContext(RegisterReportContext);
}

// The register and report share the same authorised, filtered row model.
export function reportCell(node: ReactNode): ReportCell {
  if (typeof node === "number" || typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(reportCell).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return reportCell(node.props.children);
  return "";
}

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

export function printReport(report: OperationalReport) {
  const popup = window.open("", "_blank", "popup");
  if (!popup) throw new Error("Allow pop-ups for ConStat to print this report.");
  popup.opener = null;
  const doc = popup.document;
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
  const print = addText(doc.body, "button", "Print or save as PDF");
  print.addEventListener("click", () => popup.print());
  popup.focus();
  // Keep the report available in the opened window after cancelling print.
  popup.requestAnimationFrame(() => popup.print());
}

export function ExportMenu({ makeReport, pdfOnly = false, label = "Export" }: {
  makeReport: () => OperationalReport; pdfOnly?: boolean; label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const run = async (format: "csv" | "xlsx" | "pdf") => {
    if (busy) return;
    setBusy(true);
    try {
      const report = makeReport();
      const name = filename(report.title);
      if (format === "csv") saveFile(new Blob([csvReport(report)], { type: "text/csv;charset=utf-8" }), `${name}.csv`);
      else if (format === "xlsx") {
        const { default: excel } = await import("write-excel-file/browser");
        const cells = reportRows(report).map(row => row.map(value => typeof value === "string" ? { type: String, value } : value));
        await excel(cells, { sheet: "Records" }).toFile(`${name}.xlsx`);
      } else printReport(report);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not export the report.");
    } finally {
      setBusy(false);
    }
  };
  if (pdfOnly) return <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => void run("pdf")}><Download size={15} />{label}</button>;
  return <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger className="btn btn-secondary register-export-button" disabled={busy} aria-label={label}>
      <Download size={15} aria-hidden="true" /><span>{busy ? "Exporting…" : label}</span><ChevronDown size={14} aria-hidden="true" />
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content className="dashboard-standing-range-menu" align="end" sideOffset={6} collisionPadding={8} aria-label="Report format">
        <DropdownMenu.Item className="dashboard-standing-range-option" onSelect={() => void run("csv")}>CSV</DropdownMenu.Item>
        <DropdownMenu.Item className="dashboard-standing-range-option" onSelect={() => void run("xlsx")}>Excel (.xlsx)</DropdownMenu.Item>
        <DropdownMenu.Item className="dashboard-standing-range-option" onSelect={() => void run("pdf")}>Print or save as PDF</DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>;
}

export function RegisterReportExport({ makeSection, options }: { makeSection: () => ReportSection; options: RegisterReport }) {
  const registration = useRegisterReport();
  const { from, to, period } = useReportingPeriod();
  if (!registration?.target || !registration.header) return null;
  const { title, dated } = registration.header;
  const range = from && to ? from === to ? displayDate(from) : `${displayDate(from)} – ${displayDate(to)}` :
    from ? `From ${displayDate(from)}` : to ? `Through ${displayDate(to)}` : "";
  const reportPeriod = options.period ?? (dated ? [period.preset, range].filter(Boolean).join(" · ") : "All entries");
  return createPortal(<ExportMenu makeReport={() => ({
    title: options.title ?? title,
    site: registration.site,
    period: reportPeriod,
    sections: [{ ...makeSection(), totals: options.totals }],
  })} />, registration.target);
}
