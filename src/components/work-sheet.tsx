"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { businessDay } from "@/lib/entry-edit-window";
import { customMetricSnapshot, customTrackingDefinitionSchema, customTrackingEntrySchema, entryParameterValues, type CustomTrackingDefinition, type CustomTrackingEntry } from "@/lib/custom-tracking";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { displayDate, money, number } from "@/lib/format";
import { newId } from "@/lib/id";
import { canWrite } from "@/lib/permissions";
import { siteTrackingWorkspace } from "@/lib/tracking-workspace";
import { visibleWorkItems } from "@/lib/work-item-selection";
import { setMetricRemoved } from "@/lib/tracking-removal";
import { workItemCurrentRate, workItemPricedTotalsForRange, workItemTotals, workItemUnit, WORK_QUANTITY, WORK_QUANTITY_NONNEGATIVE_MESSAGE, WORK_REMARKS, WORK_REMOVED } from "@/lib/work-sheet";
import { dashboardReportHref, reportLinkedDate } from "@/lib/daily-report-navigation";
import { CompactRecordActions } from "./compact-record-actions";
import { SmartSelect } from "./smart-select";
import { useEntryWindow, EntryWindowNotice } from "./entry-edit-window";
import { WorkspaceHeaderControls } from "./overview-header";
import { openReportingPeriodSelector, useReportingPeriod } from "./reporting-period";
import { viewableRecordCount } from "@/lib/record-list-state";
import { useStore } from "./store";
import { Button, Field, Modal, PageHeading, Table } from "./ui";
import { WorkValueTable } from "./work-value-table";
import { MetricForm } from "./custom-tracking";

export function WorkSheetPage({ projectId, onOpenHistory }: { projectId: string; onOpenHistory: () => void }) {
  const { db, role, readOnly, canViewWorkValues, trackingViewMetricIds, trackingMetricIds } = useStore();
  const params = useSearchParams();
  const router = useRouter();
  const { from, to } = useReportingPeriod();
  const [adding, setAdding] = useState(false);
  const config = defaultMetricConfiguration(db, projectId, "work-log");
  const viewMetricIds = trackingViewMetricIds ?? trackingMetricIds;
  const items = visibleWorkItems(db, projectId, viewMetricIds);
  const selectedItem = items.find(item => item.definition.id === params.get("item"));
  const openItem = (id: string) => router.push(`/work-log?item=${encodeURIComponent(id)}`, { scroll: false });
  const closeItem = () => router.replace("/work-log", { scroll: false });
  const historical = db.defaultTrackingEntries.filter(entry => entry.projectId === projectId && entry.metricId === "work-log");
  const canViewHistory = viewMetricIds === null || viewMetricIds.includes("work-log");
  const canViewEarlierWork = viewMetricIds === null || viewMetricIds.includes("work");
  const canConfigure = !readOnly && role === "Super Admin";
  return <div className="work-records-page work-sheet-page">
    <PageHeading title={config.name} description="Review work executed by item."
      action={<WorkspaceHeaderControls action={canConfigure && items.length ?
        <Button onClick={() => setAdding(true)}><Plus size={16} />Add work item</Button> : undefined} />} />
    {!items.length ? <div className="panel work-sheet-empty"><strong>No work items yet</strong>
      <p>{canConfigure ? "Add a work item with its description and unit to begin recording quantities." : "A site administrator can add work items here."}</p>
      {canConfigure && <Button variant="secondary" onClick={() => setAdding(true)}>Add work item</Button>}
    </div> : <div className="work-sheet-summary"><WorkValueTable items={items} entries={db.customTrackingEntries} from={from} to={to}
      rateEvents={db.workItemRateEvents} canViewValues={canViewWorkValues} canEditRates={canConfigure}
      quantityHeading="Quantity executed" onOpenItem={openItem} compactWorkSheet /></div>}
    {canViewHistory && historical.length > 0 && <div className="work-sheet-history-link">
      <button type="button" className="work-sheet-history-action" onClick={onOpenHistory}>Earlier dated sheets</button>
    </div>}
    {canViewEarlierWork && <div className="work-sheet-history-link"><Link href="/work">Earlier Daily Work records</Link></div>}
    {adding && <AddWorkItem projectId={projectId} onClose={() => setAdding(false)} />}
    {selectedItem && <WorkItemRecordsPage definition={selectedItem.definition} onClose={closeItem} />}
  </div>;
}

export function AddWorkItem({ projectId, onClose, inline = false }: { projectId: string; onClose: () => void; inline?: boolean }) {
  const { db, saveTrackingMetric } = useStore();
  const [id] = useState(newId);
  const [description, setDescription] = useState("");
  const [unitChoice, setUnitChoice] = useState("");
  const [customUnit, setCustomUnit] = useState("");
  const [rateInput, setRateInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [workspaceUpdatedAt] = useState(siteTrackingWorkspace(db, projectId).serverUpdatedAt ?? null);
  const selectedUnit = unitChoice === "custom" ? customUnit : unitChoice;
  async function submit(event: React.FormEvent) {
    event.preventDefault(); if (busy) return;
    setError("");
    const unit = selectedUnit;
    if (!unit.trim()) { setError("Enter a unit."); return; }
    const rate = rateInput.trim() === "" ? undefined : Number(rateInput);
    if (rate !== undefined && (!Number.isFinite(rate) || rate < 0 || rate > 1e12)) { setError("Enter a valid rate from ₹0 to ₹1 trillion."); return; }
    const stamp = new Date().toISOString();
    const parsed = customTrackingDefinitionSchema.safeParse({ id, projectId, name: description,
      description: "", status: "Active", metricRole: "activity", dataType: "text", unit: "", showOnDashboard: false,
      parameters: [
        { id: WORK_QUANTITY, name: "Quantity executed", dataType: "number", unit, required: true, showOnDashboard: false },
        { id: WORK_REMARKS, name: "Remarks", dataType: "text", unit: "", required: false, showOnDashboard: false },
        { id: WORK_REMOVED, name: "Removed", dataType: "yes_no", unit: "", required: false, showOnDashboard: false },
      ], createdAt: stamp, updatedAt: stamp,
    });
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Check the work item."); return; }
    setBusy(true);
    try { await saveTrackingMetric(parsed.data, "Daily Work", { mode: "create", metricUpdatedAt: null, workspaceUpdatedAt },
      rate === undefined ? undefined : { unit: unit.trim(), rate });
      toast.success("Work item added to Work Sheet."); onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not add the work item."); }
    finally { setBusy(false); }
  }
  const form = <form className="record-form" onSubmit={submit}><fieldset disabled={busy} className="metric-form-fields work-item-fields">
      <Field label="Description of work" required><input required maxLength={200} value={description} onChange={e => setDescription(e.target.value)} /></Field>
      <Field label="Unit" required><SmartSelect required searchable={false} value={unitChoice} onChange={e => setUnitChoice(e.target.value)}>
        <option value="">Select unit</option><option value="m³">m³</option><option value="m²">m²</option>
        <option value="metres">metres</option><option value="tonnes">tonnes</option><option value="numbers">numbers</option>
        <option value="custom">Add custom unit…</option>
      </SmartSelect></Field>
      {unitChoice === "custom" && <Field label="Custom unit" required><input required maxLength={50} value={customUnit} onChange={e => setCustomUnit(e.target.value)} /></Field>}
      <Field label={selectedUnit.trim() ? `Rate per ${selectedUnit.trim()} (₹)` : "Rate per unit (₹)"}>
        <input type="number" inputMode="decimal" min="0" max="1000000000000" step="any" value={rateInput}
          onChange={event => setRateInput(event.target.value)} placeholder="Optional" />
      </Field>
    </fieldset>{error && <p className="form-error" role="alert">{error}</p>}
      <p className="hint">Daily entries will record the date and quantity.</p>
      <div className="form-actions"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : inline ? "Add work item" : "Save work item"}</Button></div>
    </form>;
  return inline ? <section className="tracking-setup-form" aria-label="Add work item">
    <div className="tracking-setup-form-heading"><div><small>Work Log</small><h2>Add work item</h2></div>
      <button type="button" aria-label="Close Add work item" onClick={onClose}><X size={19} /></button></div>{form}
  </section> : <Modal open title="Add work item" description="Create one site tracking metric for this work item." onClose={onClose}>{form}</Modal>;
}

export function WorkItemRecordsPage({ definition, onClose }: { definition: CustomTrackingDefinition; onClose?: () => void }) {
  return <Suspense fallback={<div className="panel loading" role="status">Loading work item records…</div>}>
    {onClose ? <Modal open title={definition.name} description="Dated work entries for this item." className="work-item-records-modal" onClose={onClose}>
      <WorkItemRecordsContent definition={definition} inSheet />
    </Modal> : <WorkItemRecordsContent definition={definition} />}
  </Suspense>;
}

export function WorkItemLegacyRedirect({ definition }: { definition: CustomTrackingDefinition }) {
  return <Suspense fallback={<p role="status">Opening Work Sheet…</p>}><WorkItemLegacyRedirectContent definition={definition} /></Suspense>;
}

function WorkItemLegacyRedirectContent({ definition }: { definition: CustomTrackingDefinition }) {
  const params = useSearchParams();
  const router = useRouter();
  const query = params.toString();
  useEffect(() => {
    const next = new URLSearchParams(query);
    next.set("item", definition.id);
    router.replace(`/work-log?${next}`, { scroll: false });
  }, [definition.id, query, router]);
  return <p role="status">Opening Work Sheet…</p>;
}

function WorkItemRecordsContent({ definition, inSheet = false }: { definition: CustomTrackingDefinition; inSheet?: boolean }) {
  const { db, role, readOnly, canViewWorkValues, trackingMetricIds, trackingViewMetricIds, saveOperationalRecord } = useStore();
  const params = useSearchParams();
  const router = useRouter();
  const linkedDate = reportLinkedDate(params, definition.projectId);
  const { from: periodFrom, to: periodTo, minimumDate } = useReportingPeriod();
  const from = linkedDate ?? periodFrom;
  const to = linkedDate ?? periodTo;
  const [editing, setEditing] = useState<CustomTrackingEntry | "new" | null>(null);
  const [view, setView] = useState<CustomTrackingEntry | null>(null);
  const [removing, setRemoving] = useState<CustomTrackingEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [manualRateOpen, setManualRateOpen] = useState(false);
  const [editingFields, setEditingFields] = useState(false);
  const [removingItem, setRemovingItem] = useState(false);
  const rateRequested = params.get("rate") === "1";
  const canConfigureRate = role === "Super Admin" && !readOnly;
  const closeRate = () => {
    setManualRateOpen(false);
    if (rateRequested) router.replace(`/work-log?item=${encodeURIComponent(definition.id)}`, { scroll: false });
  };
  const metricKey = `custom:${definition.id}`;
  const canView = trackingViewMetricIds === null || trackingViewMetricIds.includes(metricKey);
  const canEdit = !readOnly && definition.status === "Active" && canWrite(role, "customTrackingEntries") &&
    (trackingMetricIds === null || trackingMetricIds.includes(metricKey));
  const allEntries = useMemo(() => db.customTrackingEntries.filter(row => row.projectId === definition.projectId && row.definitionId === definition.id),
    [db.customTrackingEntries, definition.id, definition.projectId]);
  const activeEntries = allEntries.filter(row => entryParameterValues(row)[WORK_REMOVED] !== "Yes");
  const entries = activeEntries.filter(row => (!from || row.date >= from) && (!to || row.date <= to))
    .toSorted((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const priced = canViewWorkValues ? workItemPricedTotalsForRange(definition, db.customTrackingEntries,
    db.workItemRateEvents, from, to) : [];
  if (!canView) return <PageHeading title="Tracking metric unavailable" description="You do not have access to this work item." />;
  const quantity = (row: CustomTrackingEntry) => {
    const unit = row.definition?.parameters?.find(field => field.id === WORK_QUANTITY)?.unit ?? "";
    return `${number(Number(entryParameterValues(row)[WORK_QUANTITY]))}${unit ? ` ${unit}` : ""}`;
  };
  const actions = (row: CustomTrackingEntry) => <CompactRecordActions name={`${definition.name} ${displayDate(row.date)}`} record={row}
    onView={() => setView(row)} onEdit={canEdit ? () => setEditing(row) : undefined} onDelete={canEdit ? () => setRemoving(row) : undefined}
    portalWithinDialog={inSheet} />;
  async function remove() {
    if (!removing || busy) return;
    setBusy(true); setError("");
    try { await saveRemoved(); } finally { setBusy(false); }
  }
  // Keep a saved snapshot and record ID so removal changes only this entry.
  async function saveRemoved() {
    if (!removing) return;
    try { await saveOperationalRecord("customTrackingEntries", { ...removing,
      values: { ...entryParameterValues(removing), [WORK_REMOVED]: "Yes" }, updatedAt: new Date().toISOString() });
      toast.success("Entry removed from the cumulative total."); setRemoving(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not remove this entry."); }
  }
  const headingActions = canEdit || canConfigureRate ? <div className="work-log-heading-actions">
    {canEdit && <Button onClick={() => setEditing("new")}><Plus size={16} />Add entry</Button>}
    {canConfigureRate && <Button variant="secondary" onClick={() => setManualRateOpen(true)}>{workItemCurrentRate(db.workItemRateEvents, definition.id, workItemUnit(definition)) === undefined ? "Set rate" : "Edit rate"}</Button>}
    {canConfigureRate && <Button variant="secondary" onClick={() => setEditingFields(true)}>Edit fields</Button>}
  </div> : undefined;
  return <div className="work-records-page">
    {inSheet ? <div className="work-item-sheet-heading"><h3>Entries</h3>{headingActions}</div> :
      <PageHeading title={definition.name} description="Record and review quantities for this work item."
        action={!linkedDate ? <WorkspaceHeaderControls action={headingActions} /> : headingActions} />}
    <div className="metric-record-toolbar">{!inSheet && <Link href="/work-log">Work Sheet</Link>}
      {linkedDate ? <div className="report-linked-date" role="status">
        <span>Daily report · <strong>{displayDate(linkedDate)}</strong></span>
        <Link href={dashboardReportHref(definition.projectId, linkedDate)}>← Daily report</Link>
        <Link href={`/work-log?item=${encodeURIComponent(definition.id)}`}>Use usual filters</Link>
      </div> : null}
    </div>
    <Table className="work-records-table" rows={entries} empty={linkedDate ? `No entries for ${displayDate(linkedDate)}.` : "No entries for this period."}
      recordList={linkedDate ? undefined : { totalCount: viewableRecordCount(activeEntries, minimumDate), periodCount: entries.length,
        onClear: () => {}, onChangePeriod: openReportingPeriodSelector }}
      action={!linkedDate && canEdit ? <Button onClick={() => setEditing("new")}>Add entry</Button> : undefined}
      columns={[{ title: "Date", render: row => displayDate(row.date) },
        { title: "Quantity executed", render: quantity }, { title: "Remarks", render: row => entryParameterValues(row)[WORK_REMARKS] || "—" },
        { title: "Actions", render: actions }]}
      mobileCard={row => <div className="work-record-card"><strong>{displayDate(row.date)}</strong><span>{quantity(row)}</span>
        <p>{entryParameterValues(row)[WORK_REMARKS] || "—"}</p>{actions(row)}</div>} />
    {canViewWorkValues && priced.length > 0 && <div className="work-item-valuation"><strong>Recorded value in this period</strong>
      {priced.map((line, index) => <p key={`${line.unit}:${line.rate}:${index}`}><span>{number(line.quantity ?? 0)} {line.unit} · {line.rate === null ? "No rate" : `${money(line.rate)} per unit`}</span>
        <strong>{line.value === null ? "—" : money(line.value)}</strong></p>)}
    </div>}
    {view && <Modal open title={`${definition.name} · ${displayDate(view.date)}`} description="Saved work entry." onClose={() => setView(null)}>
      <dl className="details"><div><dt>Date</dt><dd>{displayDate(view.date)}</dd></div><div><dt>Quantity executed</dt><dd>{quantity(view)}</dd></div>
        <div><dt>Remarks</dt><dd>{entryParameterValues(view)[WORK_REMARKS] || "—"}</dd></div>
        {(view.definition?.parameters ?? []).filter(field => ![WORK_QUANTITY, WORK_REMARKS, WORK_REMOVED].includes(field.id))
          .map(field => <div key={field.id}><dt>{field.name}</dt><dd>{entryParameterValues(view)[field.id] || "—"}{entryParameterValues(view)[field.id] && field.unit ? ` ${field.unit}` : ""}</dd></div>)}
      </dl>
      <div className="form-actions"><Button variant="secondary" onClick={() => setView(null)}>Close</Button></div></Modal>}
    {editing && <WorkItemEntryForm key={editing === "new" ? "new" : editing.id} definition={definition}
      entry={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    {canConfigureRate && (manualRateOpen || rateRequested) && <WorkItemRateEditor definition={definition}
      entries={allEntries} requestedUnit={params.get("unit") ?? ""} onClose={closeRate} />}
    {canConfigureRate && <button type="button" className="work-item-remove-action" onClick={() => setRemovingItem(true)}>Remove work item</button>}
    {canConfigureRate && editingFields && <MetricForm projectId={definition.projectId} definition={definition}
      initialGroup="Daily Work" onClose={() => setEditingFields(false)} />}
    {canConfigureRate && removingItem && <Modal open title={`Remove ${definition.name}?`}
      description="Remove this work item from active tracking. Its records and rates remain in Removed items and can be restored."
      onClose={() => { if (!busy) setRemovingItem(false); }}>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions"><Button variant="secondary" onClick={() => setRemovingItem(false)} disabled={busy}>Cancel</Button>
        <Button disabled={busy} onClick={async () => {
          if (busy) return;
          setBusy(true); setError("");
          try {
            const settings = siteTrackingWorkspace(db, definition.projectId);
            const next = setMetricRemoved(settings, { id: `custom:${definition.id}`, label: definition.name,
              group: "Daily Work", href: `/work-log?item=${encodeURIComponent(definition.id)}`, hidden: false, definition }, true);
            await saveOperationalRecord("trackingWorkspaces", { ...next, updatedAt: new Date().toISOString() });
            toast.success(`${definition.name} moved to Removed items.`);
            setRemovingItem(false);
            router.replace("/work-log", { scroll: false });
          } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not remove the work item."); }
          finally { setBusy(false); }
        }}>{busy ? "Removing…" : "Remove work item"}</Button></div>
    </Modal>}
    {removing && <Modal open title="Remove entry" description={`Remove the ${displayDate(removing.date)} entry from the cumulative total?`} onClose={() => setRemoving(null)}>
      <p>The saved record is retained in history.</p>{error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions"><Button variant="secondary" onClick={() => setRemoving(null)}>Cancel</Button><Button disabled={busy} onClick={remove}>{busy ? "Removing…" : "Remove entry"}</Button></div></Modal>}
  </div>;
}

function WorkItemRateEditor({ definition, entries, requestedUnit, onClose }: {
  definition: CustomTrackingDefinition; entries: CustomTrackingEntry[]; requestedUnit: string; onClose: () => void;
}) {
  const { db, setWorkItemRate } = useStore();
  const units = [...new Set([workItemUnit(definition), ...workItemTotals(definition, entries).map(row => row.unit),
    ...db.workItemRateEvents.filter(event => event.definitionId === definition.id).map(event => event.unit)])].filter(Boolean);
  const initialUnit = units.includes(requestedUnit) ? requestedUnit : units[0] ?? "";
  const [unit, setUnit] = useState(initialUnit);
  const [rateInput, setRateInput] = useState(() => {
    const current = workItemCurrentRate(db.workItemRateEvents, definition.id, initialUnit);
    return current === undefined ? "" : String(current);
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const currentRate = workItemCurrentRate(db.workItemRateEvents, definition.id, unit);
  const previousQuantity = workItemTotals(definition, entries).some(row => row.unit === unit);
  async function submit(event: React.FormEvent) {
    event.preventDefault(); if (busy) return;
    const rate = Number(rateInput);
    if (rateInput.trim() === "" || !Number.isFinite(rate) || rate < 0 || rate > 1e12) {
      setError("Enter a valid rate from ₹0 to ₹1 trillion."); return;
    }
    setBusy(true); setError("");
    try {
      await setWorkItemRate(definition.projectId, definition.id, unit, rate);
      toast.success(currentRate === undefined ? "Work rate set." : "Work rate updated for new entries.");
      onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save the work rate."); }
    finally { setBusy(false); }
  }
  return <Modal open title={`${currentRate === undefined ? "Set" : "Edit"} rate · ${definition.name}`}
    description="Rates are set for one recorded unit at a time." onClose={onClose}>
    <form className="record-form" onSubmit={submit}><fieldset disabled={busy} className="metric-form-fields">
      <Field label="Unit"><SmartSelect value={unit} onChange={event => {
        const nextUnit = event.target.value;
        setUnit(nextUnit);
        const nextRate = workItemCurrentRate(db.workItemRateEvents, definition.id, nextUnit);
        setRateInput(nextRate === undefined ? "" : String(nextRate));
      }}>{units.map(value => <option key={value} value={value}>{value}</option>)}</SmartSelect></Field>
      <Field label={`Rate per ${unit} (₹)`} required><input type="number" inputMode="decimal" min="0" max="1000000000000"
        step="any" required value={rateInput} onChange={event => setRateInput(event.target.value)} /></Field>
      <p className="hint">{currentRate === undefined && previousQuantity
        ? `This first rate also applies to previously recorded quantities in ${unit}.`
        : currentRate === undefined ? "New quantities will use this rate."
          : "A changed rate applies to new entries. Earlier entries keep their previous rate."}</p>
    </fieldset>{error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save rate"}</Button></div>
    </form>
  </Modal>;
}

function WorkItemEntryForm({ definition, entry, onClose }: { definition: CustomTrackingDefinition; entry?: CustomTrackingEntry; onClose: () => void }) {
  const { saveOperationalRecord } = useStore();
  const window = useEntryWindow(entry);
  const [id] = useState(() => entry?.id ?? newId());
  const [date, setDate] = useState(entry?.date ?? businessDay());
  const [quantity, setQuantity] = useState(entry ? entryParameterValues(entry)[WORK_QUANTITY] ?? "" : "");
  const [remarks, setRemarks] = useState(entry ? entryParameterValues(entry)[WORK_REMARKS] ?? "" : "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const unit = (entry?.definition ?? definition).parameters?.find(field => field.id === WORK_QUANTITY)?.unit ?? "";
  const quantityError = quantity.trim() && Number.isFinite(Number(quantity)) && Number(quantity) < 0
    ? WORK_QUANTITY_NONNEGATIVE_MESSAGE : "";
  async function submit(event: React.FormEvent) {
    event.preventDefault(); if (busy) return; setError("");
    try {
      window.check(date);
      if (quantity.trim() === "" || !Number.isFinite(Number(quantity))) throw new Error("Enter a valid quantity.");
      if (quantityError) return;
      const stamp = new Date().toISOString();
      const parsed = customTrackingEntrySchema.parse({ id, projectId: definition.projectId, definitionId: definition.id,
        definition: entry?.definition ?? customMetricSnapshot(definition), date, value: "",
        values: { ...(entry ? entryParameterValues(entry) : {}), [WORK_QUANTITY]: quantity, [WORK_REMARKS]: remarks, [WORK_REMOVED]: "No" },
        createdAt: entry?.createdAt ?? stamp, updatedAt: stamp });
      setBusy(true); await saveOperationalRecord("customTrackingEntries", parsed);
      toast.success(entry ? "Entry updated." : "Entry added."); onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save the entry."); }
    finally { setBusy(false); }
  }
  return <Modal open title={entry ? `Edit ${definition.name} entry` : `Add ${definition.name} entry`} description="Record the quantity executed on one date." onClose={onClose}>
    <form className="record-form" onSubmit={submit} noValidate><EntryWindowNotice record={entry} date={date} />
      <fieldset disabled={busy || window.locked} className="metric-form-fields">
        <Field label="Date" required><input type="date" required {...window.dateProps} value={date} onChange={e => setDate(e.target.value)} /></Field>
        <Field label={`Quantity executed${unit ? ` (${unit})` : ""}`} required error={quantityError}><input type="number" min={0} step="any" required aria-invalid={!!quantityError} value={quantity} onChange={e => setQuantity(e.target.value)} /></Field>
        <Field label="Remarks"><textarea rows={3} maxLength={2000} value={remarks} onChange={e => setRemarks(e.target.value)} /></Field>
      </fieldset>{error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || window.locked}>{busy ? "Saving…" : "Save entry"}</Button></div>
    </form>
  </Modal>;
}
