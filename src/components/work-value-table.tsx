"use client";

import Link from "next/link";
import { type CustomTrackingDefinition, type CustomTrackingEntry } from "@/lib/custom-tracking";
import { money, number } from "@/lib/format";
import { workItemCurrentRate, workItemPricedTotalsForRange, workItemTotalsForRange, workItemUnit,
  type WorkItemRateEvent } from "@/lib/work-sheet";

type Item = { id: string; label: string; href: string; definition: CustomTrackingDefinition };
type Line = { unit: string; quantity: number | null; rate: number | null; value: number | null };

export function WorkValueTable({ items, entries, rateEvents, from = "", to = "", canViewValues, canEditRates, quantityHeading = "Quantity executed", dashboardSummary = false }: {
  items: Item[]; entries: CustomTrackingEntry[]; rateEvents: WorkItemRateEvent[]; from?: string; to?: string;
  canViewValues: boolean; canEditRates: boolean; quantityHeading?: string; dashboardSummary?: boolean;
}) {
  const rows = items.map(item => {
    const priced = canViewValues ? workItemPricedTotalsForRange(item.definition, entries, rateEvents, from, to) : [];
    const plain = !canViewValues ? workItemTotalsForRange(item.definition, entries, from, to) : [];
    const unit = workItemUnit(item.definition);
    const lines: Line[] = canViewValues
      ? priced.length ? priced : [{ unit, quantity: null, rate: workItemCurrentRate(rateEvents, item.id, unit) ?? null, value: null }]
      : plain.length ? plain.map(row => ({ ...row, rate: null, value: null })) : [{ unit, quantity: null, rate: null, value: null }];
    return { item, lines };
  });
  const allLines = rows.flatMap(row => row.lines);
  const pricedLines = allLines.filter(line => line.value !== null);
  const total = pricedLines.reduce((sum, line) => sum + (line.value ?? 0), 0);
  const missingCount = rows.filter(row => row.lines.some(line => line.rate === null && (!dashboardSummary || line.quantity !== null))).length;
  const rateCell = (item: Item, line: Line) => line.rate !== null ? money(line.rate) :
    canEditRates ? <Link className="work-rate-link" href={`${item.href}?rate=1&unit=${encodeURIComponent(line.unit)}`}>Set rate</Link> : "—";

  return <div className={`work-value-presentation${canViewValues && !dashboardSummary ? " is-priced" : ""}${dashboardSummary ? " dashboard-work-value-summary" : ""}`}>
    <div className="table-scroll work-value-table"><table>
      <colgroup><col className="work-col-serial" /><col className="work-col-name" /><col className="work-col-quantity" />
        <col className="work-col-unit" />{canViewValues && !dashboardSummary && <><col className="work-col-rate" /><col className="work-col-value" /></>}</colgroup>
      <thead><tr><th scope="col">Sl. No.</th><th scope="col">Work item</th><th className="work-numeric" scope="col">{quantityHeading}</th>
        <th scope="col">Unit</th>{canViewValues && !dashboardSummary && <><th className="work-numeric" scope="col">Rate (₹/unit)</th><th className="work-numeric" scope="col">Value (₹)</th></>}</tr></thead>
      <tbody>{rows.flatMap(({ item, lines }, itemIndex) => lines.map((line, lineIndex) => <tr key={`${item.id}:${line.unit}:${line.rate}:${lineIndex}`}>
        {lineIndex === 0 && <><td className="work-serial" rowSpan={lines.length}>{itemIndex + 1}</td>
          <td className="work-name" rowSpan={lines.length}><Link href={item.href}>{item.label}</Link></td></>}
        <td className="work-numeric"><strong>{line.quantity === null ? "—" : number(line.quantity)}</strong></td>
        <td className="work-unit">{line.unit || "—"}</td>
        {canViewValues && !dashboardSummary && <><td className="work-numeric">{rateCell(item, line)}</td>
          <td className="work-numeric"><strong>{line.value === null ? "—" : money(line.value)}</strong></td></>}
      </tr>))}</tbody>
      {canViewValues && !dashboardSummary && <tfoot><tr><th colSpan={5} scope="row">Total value of work recorded</th>
        <td className="work-numeric"><strong>{pricedLines.length ? money(total) : "—"}</strong></td></tr></tfoot>}
    </table></div>
    <div className="work-value-mobile">{rows.map(({ item, lines }, itemIndex) => <section key={item.id} className="work-value-mobile-item">
      <div className="work-value-mobile-title"><span>{itemIndex + 1}.</span><Link href={item.href}>{item.label}</Link></div>
      {lines.map((line, index) => <dl key={`${line.unit}:${line.rate}:${index}`} className="work-value-mobile-line">
        <div><dt>{quantityHeading}</dt><dd>{line.quantity === null ? "—" : number(line.quantity)}</dd></div>
        <div><dt>Unit</dt><dd>{line.unit || "—"}</dd></div>
        {canViewValues && !dashboardSummary && <><div><dt>Rate (₹/unit)</dt><dd>{rateCell(item, line)}</dd></div>
          <div><dt>Value (₹)</dt><dd>{line.value === null ? "—" : money(line.value)}</dd></div></>}
      </dl>)}
    </section>)}</div>
    {canViewValues && dashboardSummary && <div className="dashboard-work-value-footer"><span>Total value of work recorded</span><strong>{pricedLines.length ? money(total) : "—"}</strong></div>}
    {canViewValues && !dashboardSummary && <div className="work-value-mobile-footer"><span>Total value of work recorded</span><strong>{pricedLines.length ? money(total) : "—"}</strong></div>}
    {canViewValues && missingCount > 0 && <p className="work-value-note">{dashboardSummary && pricedLines.length > 0 ? "Partial total · " : ""}{missingCount} work {missingCount === 1 ? "item has" : "items have"} no rate.</p>}
  </div>;
}
