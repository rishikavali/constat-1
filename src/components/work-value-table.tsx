"use client";

import Link from "next/link";
import { useId, useState, type MouseEvent } from "react";
import { type CustomTrackingDefinition, type CustomTrackingEntry } from "@/lib/custom-tracking";
import { money } from "@/lib/format";
import { formatWorkQuantity, workQuantityDecimals } from "@/lib/work-quantity-display";
import { workItemPricedTotalsForRange, workItemRatesForSite, workItemTotalsForRange, workItemUnit,
  type WorkItemRateEvent } from "@/lib/work-sheet";
import { SummaryRecordLink } from "./summary-register-link";

type Item = { id: string; label: string; href: string; definition: CustomTrackingDefinition };
type Line = { unit: string; quantity: number | null; rate: number | null; value: number | null };

function openWorkItemRow(event: MouseEvent<HTMLTableSectionElement>) {
  if (event.defaultPrevented || !(event.target instanceof Element) || event.target.closest("a, button, input, select")) return;
  event.currentTarget.querySelector<HTMLAnchorElement>(".work-name a")?.click();
}

export function WorkValueTable({ items, entries, rateEvents, from = "", to = "", canViewValues, canEditRates, quantityHeading = "Quantity executed", dashboardSummary = false, onOpenItem, compactWorkSheet = false, linkRows = false }: {
  items: Item[]; entries: CustomTrackingEntry[]; rateEvents: WorkItemRateEvent[]; from?: string; to?: string;
  canViewValues: boolean; canEditRates: boolean; quantityHeading?: string; dashboardSummary?: boolean;
  onOpenItem?: (id: string) => void; compactWorkSheet?: boolean;
  linkRows?: boolean;
}) {
  const [showEmpty, setShowEmpty] = useState(false);
  const tableId = useId();
  const rateFor = workItemRatesForSite(canViewValues ? rateEvents : [], items[0]?.definition.projectId ?? "");
  const rows = items.map(item => {
    // Limit floating-point tails to the precision of the records included in each unit's sum.
    const decimals = new Map<string, number>();
    const notePrecision = (unit: string, raw: string) => {
      decimals.set(unit, Math.max(decimals.get(unit) ?? 0, workQuantityDecimals(raw)));
    };
    const priced = canViewValues ? workItemPricedTotalsForRange(item.definition, entries, rateFor, from, to, notePrecision) : [];
    const plain = !canViewValues ? workItemTotalsForRange(item.definition, entries, from, to, notePrecision) : [];
    const unit = workItemUnit(item.definition);
    const lines: Line[] = canViewValues
      ? priced.length ? priced : [{ unit, quantity: null, rate: rateFor(item.definition.id, unit) ?? null, value: null }]
      : plain.length ? plain.map(row => ({ ...row, rate: null, value: null })) : [{ unit, quantity: null, rate: null, value: null }];
    return { item, lines: lines.map(line => ({ ...line, displayQuantity: formatWorkQuantity(line.quantity, decimals.get(line.unit)) })) };
  });
  const allLines = rows.flatMap(row => row.lines);
  const pricedLines = allLines.filter(line => line.value !== null);
  const total = pricedLines.reduce((sum, line) => sum + (line.value ?? 0), 0);
  const missingCount = rows.filter(row => row.lines.some(line => line.rate === null && (!dashboardSummary || line.quantity !== null))).length;
  const recordedRows = dashboardSummary ? rows.filter(row => row.lines.some(line => line.quantity !== null)) : rows;
  const emptyCount = rows.length - recordedRows.length;
  const visibleRows = showEmpty ? rows : recordedRows;
  const rateCell = (item: Item, line: Line) => line.rate !== null ? money(line.rate) :
    canEditRates ? <Link className="work-rate-link" href={`${item.href}${item.href.includes("?") ? "&" : "?"}rate=1&unit=${encodeURIComponent(line.unit)}`}>Set rate</Link> : "—";
  const itemName = (item: Item) => onOpenItem
    ? <button type="button" className="work-item-open" onClick={() => onOpenItem(item.definition.id)}>{item.label}</button>
    : dashboardSummary ? <SummaryRecordLink href={item.href}>{item.label}</SummaryRecordLink>
      : <Link href={item.href}>{item.label}</Link>;

  const scrollableSummary = dashboardSummary && canViewValues;
  return <div className={`work-value-presentation${canViewValues ? " is-priced" : ""}${dashboardSummary ? " dashboard-work-value-summary" : ""}`}>
    {dashboardSummary && !visibleRows.length ? <p id={tableId} className="hint">No work recorded for this period</p> :
    <div id={tableId} className="table-scroll work-value-table" tabIndex={scrollableSummary ? 0 : undefined}
      role={scrollableSummary ? "region" : undefined} aria-label={scrollableSummary ? "Work done rates and values" : undefined}>
      <table className="workspace-table">
      <colgroup><col className="work-col-serial" /><col className="work-col-name" /><col className="work-col-quantity" />
        <col className="work-col-unit" />{canViewValues && <><col className="work-col-rate" /><col className="work-col-value" /></>}</colgroup>
      <thead><tr><th scope="col">Sl. No.</th><th scope="col">Work item</th><th className="work-numeric" scope="col">{quantityHeading}</th>
        <th scope="col">Unit</th>{canViewValues && <><th className="work-numeric" scope="col">Rate (₹/unit)</th><th className="work-numeric" scope="col">Value (₹)</th></>}</tr></thead>
      {visibleRows.map(({ item, lines }, itemIndex) => <tbody key={item.id} className={linkRows ? "summary-linked-rows" : undefined}
        onClick={linkRows ? openWorkItemRow : undefined}>
        {lines.map((line, lineIndex) => <tr key={`${line.unit}:${line.rate}:${lineIndex}`} data-table-continuation={lineIndex > 0 ? "" : undefined}>
        {lineIndex === 0 && <><td className="work-serial" data-table-column="serial" rowSpan={lines.length}>{itemIndex + 1}</td>
          <td className="work-name" rowSpan={lines.length}>{itemName(item)}</td></>}
        <td className="work-numeric"><strong>{line.displayQuantity}</strong></td>
        <td className="work-unit">{line.unit || "—"}</td>
        {canViewValues && <><td className="work-numeric">{rateCell(item, line)}</td>
          <td className="work-numeric"><strong>{line.value === null ? "—" : money(line.value)}</strong></td></>}
      </tr>)}</tbody>)}
      {canViewValues && !dashboardSummary && !compactWorkSheet && <tfoot><tr><th colSpan={5} scope="row">Total value of work recorded</th>
        <td className="work-numeric"><strong>{pricedLines.length ? money(total) : "—"}</strong></td></tr></tfoot>}
    </table></div>}
    <div className="work-value-mobile">{visibleRows.map(({ item, lines }, itemIndex) => <section key={item.id} className="work-value-mobile-item">
      <div className="work-value-mobile-title"><span>{itemIndex + 1}.</span>{itemName(item)}</div>
      {lines.map((line, index) => <dl key={`${line.unit}:${line.rate}:${index}`} className="work-value-mobile-line">
        <div><dt>{quantityHeading}</dt><dd>{line.displayQuantity}</dd></div>
        <div><dt>Unit</dt><dd>{line.unit || "—"}</dd></div>
        {canViewValues && <><div><dt>Rate (₹/unit)</dt><dd>{rateCell(item, line)}</dd></div>
          <div><dt>Value (₹)</dt><dd>{line.value === null ? "—" : money(line.value)}</dd></div></>}
      </dl>)}
    </section>)}</div>
    {canViewValues && dashboardSummary && visibleRows.length > 0 && <div className="dashboard-work-value-footer"><span>Total value of work recorded</span><strong>{pricedLines.length ? money(total) : "—"}</strong></div>}
    {canViewValues && !dashboardSummary && <div className={compactWorkSheet ? "work-sheet-value-footer" : "work-value-mobile-footer"}><span>Total value of work recorded</span><strong>{pricedLines.length ? money(total) : "—"}</strong></div>}
    {canViewValues && missingCount > 0 && <p className="work-value-note">{dashboardSummary && pricedLines.length > 0 ? "Partial total · " : ""}{missingCount} work {missingCount === 1 ? "item has" : "items have"} no rate.</p>}
    {emptyCount > 0 && <button type="button" className="summary-compact-action" aria-controls={tableId}
      aria-expanded={showEmpty} onClick={() => setShowEmpty(open => !open)}>
      {showEmpty ? "Hide" : "Show"} {emptyCount} {emptyCount === 1 ? "item" : "items"} with no entries
    </button>}
  </div>;
}
