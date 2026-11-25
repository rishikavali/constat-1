"use client";

import { DateInput } from "./date-input";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ListChecks, Settings2, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { businessDay } from "@/lib/entry-edit-window";
import { customMetricSnapshot, customTrackingDefinitionSchema, customTrackingEntrySchema, entryParameterValues, type CustomTrackingDefinition, type CustomTrackingEntry } from "@/lib/custom-tracking";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { displayDate, inRange, money, number } from "@/lib/format";
import { newId } from "@/lib/id";
import { canWrite } from "@/lib/permissions";
import { siteTrackingWorkspace } from "@/lib/tracking-workspace";
import { visibleWorkItems } from "@/lib/work-item-selection";
import { setMetricRemoved } from "@/lib/tracking-removal";
import { workEntryUnit, workItemCurrentRate, workItemPricedTotalsForRange, workItemTotals, workItemUnit, WORK_QUANTITY, WORK_QUANTITY_NONNEGATIVE_MESSAGE, WORK_REMARKS, WORK_REMOVED } from "@/lib/work-sheet";
import { dashboardReportHref, reportLinkedDate } from "@/lib/daily-report-navigation";
import { RecordViewActions } from "./record-view-actions";
import { SmartSelect } from "./smart-select";
import { useEntryWindow, EntryWindowNotice } from "./entry-edit-window";
import { RegisterHeader, RegisterToolbar } from "./overview-header";
import { openReportingPeriodSelector, useReportingPeriod } from "./reporting-period";
import { viewableRecordCount } from "@/lib/record-list-state";
import { useStore } from "./store";
import { workspaceHome } from "@/lib/workspace-access";
import { replaceRegisterQuery, useRegisterNavigation } from "./register-navigation";
import { Button, Field, focusInvalidField, Modal, ModalDismiss, PageHeading, SearchInput, Table } from "./ui";
import { MetricForm } from "./custom-tracking";
import { useReportEntryLink } from "./report-entry-link";
import { DailyBatchEntry } from "./daily-batch-entry";

export function WorkSheetPage({ projectId, onOpenHistory }: { projectId: string; onOpenHistory: () => void }) {
  const { db, role, readOnly, trackingViewMetricIds, trackingMetricIds, canViewSummaries } = useStore();
  const params = useSearchParams();
  const period = useReportingPeriod();
  const linkedDate = reportLinkedDate(params, projectId);
  const from = linkedDate ?? period.from;
  const to = linkedDate ?? period.to;
  const request = useReportEntryLink(projectId);
  const [batch, setBatch] = useState(false);
  const [adding, setAdding] = useState(false);
  const { search, setSearch, detailId, openDetail, closeDetail, scope } = useRegisterNavigation(projectId);
  const [chooser, setChooser] = useState<"record" | "manage" | null>(null);
  const [chosenId, setChosenId] = useState("");
  const [managedItem, setManagedItem] = useState<CustomTrackingDefinition | null>(null);
  const [editing, setEditing] = useState<{ definition: CustomTrackingDefinition; record?: CustomTrackingEntry } | null>(null);
  const config = defaultMetricConfiguration(db, projectId, "work-log");
  const viewMetricIds = trackingViewMetricIds ?? trackingMetricIds;
  const items = visibleWorkItems(db, projectId, viewMetricIds);
  const itemId = params.get("item");
  const selectedItem = items.find(item => item.definition.id === itemId);
  const dropFilters = (...keys: string[]) => replaceRegisterQuery(query => keys.forEach(key => query.delete(key)));
  const historical = db.defaultTrackingEntries.filter(entry => entry.projectId === projectId && entry.metricId === "work-log");
  const canViewHistory = viewMetricIds === null || viewMetricIds.includes("work-log");
  const canViewEarlierWork = viewMetricIds === null || viewMetricIds.includes("work");
  const hasEarlierWork = db.workLogs.some(entry => entry.projectId === projectId) ||
    db.defaultTrackingEntries.some(entry => entry.projectId === projectId && entry.metricId === "work");
  const canConfigure = !readOnly && role === "Super Admin";
  const canRecord = (definition: CustomTrackingDefinition) => !readOnly && canWrite(role, "customTrackingEntries") &&
    (trackingMetricIds === null || trackingMetricIds.includes(`custom:${definition.id}`));
  const available = items.filter(item => (!itemId || item.definition.id === itemId) && canRecord(item.definition));
  const byId = new Map(items.map(item => [item.definition.id, item]));
  const allRows = db.customTrackingEntries.flatMap(record => {
    const item = byId.get(record.definitionId);
    return record.projectId === projectId && item && entryParameterValues(record)[WORK_REMOVED] !== "Yes"
      ? [{ id: record.id, record, item }] : [];
  });
  const periodRows = allRows.filter(({ record }) => inRange(record.date, from, to));
  const rows = periodRows.filter(({ record, item }) => (!itemId || itemId === record.definitionId) &&
    [item.label, displayDate(record.date), workEntryUnit(record),
    entryParameterValues(record)[WORK_REMARKS]].some(value => value?.toLowerCase().includes(search.trim().toLowerCase())))
    .toSorted((a, b) => b.record.date.localeCompare(a.record.date) || b.record.createdAt.localeCompare(a.record.createdAt) || a.id.localeCompare(b.id));
  const view = allRows.find(row => row.id === detailId && (!period.minimumDate || row.record.date >= period.minimumDate));
  const filters = `${itemId}:${from}:${to}:${search}`;
  const options = chooser === "manage" ? items : available;
  const openChooser = (kind: "record" | "manage") => {
    if (kind === "record" && available.length === 1) {
      setEditing({ definition: available[0].definition });
      return;
    }
    setChosenId(kind === "manage" ? selectedItem?.definition.id ?? (items.length === 1 ? items[0].definition.id : "") : "");
    setChooser(kind);
  };
  const rateRequested = canConfigure && params.get("rate") === "1";
  return <div className="work-records-page work-sheet-page">
    <RegisterHeader title={config.name} description="Record and review quantities executed for this site." dateControl={linkedDate ? null : undefined} />
    <RegisterToolbar search={<SearchInput value={search} onChange={setSearch} placeholder="Search work entries…" />}
      secondaryActions={<>
        {canConfigure && <Button variant="secondary" className="register-compress-secondary" aria-label="Manage work items" onClick={() => openChooser("manage")}><Settings2 size={15} aria-hidden="true" /><span>Manage work items</span></Button>}
        {available.length > 0 && <Button variant="secondary" className="register-compress-secondary" aria-label="Daily batch" onClick={() => setBatch(true)}><ListChecks size={15} aria-hidden="true" /><span>Daily batch</span></Button>}
      </>}
      action={available.length > 0 && <Button onClick={() => openChooser("record")}><Plus size={16} />Add entry</Button>} />
    {itemId && <div className="metric-record-toolbar work-sheet-filter">
      <span>Work item: <strong>{selectedItem?.label ?? "Unavailable"}</strong></span>
      <button type="button" className="work-item-open" onClick={() => dropFilters("item", "rate", "unit")}>Show all work items</button>
    </div>}
    {linkedDate && <div className="report-linked-date"><span>Daily report · {displayDate(linkedDate)}</span>
      <Link href={dashboardReportHref(projectId, linkedDate, workspaceHome(canViewSummaries))}>← Daily report</Link>
      <button type="button" className="work-item-open" onClick={() => dropFilters("reportSite", "reportDate")}>Use usual filters</button>
    </div>}
    {detailId && !view && <p className="info-note" role="status">
      This work record is unavailable. <button className="text-link" type="button" onClick={closeDetail}>Dismiss</button>
    </p>}
    {!items.length ? <div className="panel work-sheet-empty"><strong>No work items yet</strong>
      <p>{canConfigure ? "Add a work item with its description and unit to begin recording quantities." : "A site administrator can add work items here."}</p>
    </div> : <Table key={filters} className="work-sheet-register work-value-table"
      rows={rows} showAdditionalFields={false}
      recordList={{ totalCount: viewableRecordCount(allRows.map(row => row.record), period.minimumDate),
        periodCount: periodRows.length, history: { scope, filters },
        onClear: () => { setSearch(""); dropFilters("item", "rate", "unit"); }, onChangePeriod: openReportingPeriodSelector }}
      rowView={{ label: ({ item, record }) => `View ${item.label} on ${displayDate(record.date)}`, open: row => openDetail(row.id) }}
      action={available.length > 0 && <Button variant="secondary" onClick={() => openChooser("record")}>Add entry</Button>}
      columns={[
        { title: "Sl. No.", render: (_row, index) => index + 1 },
        { title: "Date", render: ({ record }) => displayDate(record.date) },
        { title: "Work item", render: ({ item }) => item.label },
        { title: "Quantity executed", className: "numeric-column", render: ({ record }) => <strong>{workEntryQuantity(record)}</strong> },
        { title: "Unit", className: "work-unit", render: ({ record }) => workEntryUnit(record) || "—" },
      ]} />}
    {canViewHistory && historical.length > 0 && <div className="work-sheet-history-link">
      <button type="button" className="work-sheet-history-action" onClick={onOpenHistory}>Earlier dated sheets</button>
    </div>}
    {canViewEarlierWork && hasEarlierWork && <div className="work-sheet-history-link"><Link href="/work">Earlier Daily Work records</Link></div>}
    {(batch || request.date) && available.length > 0 && <WorkSheetBatch items={available.map(item => item.definition)}
      initialDate={request.date ?? linkedDate ?? undefined} onClose={() => { setBatch(false); request.dismiss(); }} />}
    {adding && <AddWorkItem projectId={projectId} onClose={() => setAdding(false)} />}
    {chooser && <Modal open title={chooser === "record" ? "Choose a work item to record" : "Manage work items"} onClose={() => setChooser(null)}>
      {options.length > 0 ? <Field label="Work item" required>
        <SmartSelect value={chosenId} onChange={event => setChosenId(event.target.value)}>
          <option value="">Select work item</option>
          {options.map(item => <option value={item.definition.id} key={item.definition.id}>{item.label}</option>)}
        </SmartSelect>
      </Field> : <p className="hint">No work items yet.</p>}
      <div className="form-actions record-view-actions">
        {chooser === "manage" && <Button type="button" variant="secondary" className="work-item-manager-add"
          onClick={() => { setChooser(null); setAdding(true); }}><Plus size={16} />Add work item</Button>}
        <Button variant="secondary" onClick={() => setChooser(null)}>Cancel</Button>
        {options.length > 0 && <Button disabled={!chosenId} onClick={() => {
          const item = options.find(option => option.definition.id === chosenId);
          if (!item) return;
          if (chooser === "record") setEditing({ definition: item.definition });
          else setManagedItem(item.definition);
          setChooser(null);
        }}>{chooser === "manage" ? "Open work item" : "Continue"}</Button>}</div>
    </Modal>}
    {managedItem && <WorkItemRecordsPage definition={managedItem} onClose={() => setManagedItem(null)} />}
    {rateRequested && selectedItem && <WorkItemRateEditor definition={selectedItem.definition}
      entries={db.customTrackingEntries.filter(record => record.definitionId === selectedItem.definition.id && record.projectId === projectId)}
      requestedUnit={params.get("unit") ?? ""} onClose={() => dropFilters("rate", "unit")} />}
    {view && <WorkEntryDetails record={view.record} definition={view.item.definition} canEdit={canRecord(view.item.definition)}
      onClose={closeDetail} onEdit={() => { setEditing({ definition: view.item.definition, record: view.record }); closeDetail(); }} />}
    {editing && <WorkItemEntryForm definition={editing.definition} entry={editing.record} onClose={() => setEditing(null)} />}
  </div>;
}

const workEntryQuantity = (row: CustomTrackingEntry) => {
  const value = entryParameterValues(row)[WORK_QUANTITY]?.trim();
  return value && Number.isFinite(Number(value)) ? number(Number(value)) : "—";
};

function WorkEntryDetails({ record, definition, canEdit, onClose, onEdit }: {
  record: CustomTrackingEntry; definition: CustomTrackingDefinition; canEdit: boolean;
  onClose: () => void; onEdit: () => void;
}) {
  const { saveOperationalRecord } = useStore();
  return <Modal open title={`${definition.name} · ${displayDate(record.date)}`} description="Saved work entry." onClose={onClose}>
    <dl className="details">
      <div><dt>Date</dt><dd>{displayDate(record.date)}</dd></div>
      <div><dt>Quantity executed</dt><dd>{workEntryQuantity(record)} {workEntryUnit(record)}</dd></div>
      <div><dt>Remarks</dt><dd>{entryParameterValues(record)[WORK_REMARKS] || "—"}</dd></div>
      {(record.definition?.parameters ?? []).filter(field => ![WORK_QUANTITY, WORK_REMARKS, WORK_REMOVED].includes(field.id))
        .map(field => <div key={field.id}><dt>{field.name}</dt><dd>{entryParameterValues(record)[field.id] || "—"}
          {entryParameterValues(record)[field.id] && field.unit ? ` ${field.unit}` : ""}</dd></div>)}
    </dl>
    <RecordViewActions record={record} onClose={onClose} onEdit={canEdit ? onEdit : undefined}
      deleteTitle={`Delete ${definition.name} entry on ${displayDate(record.date)}?`}
      deleteDescription="The entry will be removed from the cumulative total and retained in saved history."
      onDelete={canEdit ? async () => { await saveOperationalRecord("customTrackingEntries", { ...record,
        values: { ...entryParameterValues(record), [WORK_REMOVED]: "Yes" }, updatedAt: new Date().toISOString() }); } : undefined} />
  </Modal>;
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
  const { db, role, readOnly, canViewWorkValues, canViewSummaries, trackingMetricIds, trackingViewMetricIds, saveOperationalRecord } = useStore();
  const params = useSearchParams();
  const router = useRouter();
  const linkedDate = reportLinkedDate(params, definition.projectId);
  const { from: periodFrom, to: periodTo, minimumDate } = useReportingPeriod();
  const from = linkedDate ?? periodFrom;
  const to = linkedDate ?? periodTo;
  const [editing, setEditing] = useState<CustomTrackingEntry | "new" | null>(null);
  const [view, setView] = useState<CustomTrackingEntry | null>(null);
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
  const addEntry = canEdit && <Button onClick={() => setEditing("new")}><Plus size={16} />Add entry</Button>;
  const management = canConfigureRate && <>
    <Button variant="secondary" onClick={() => setManualRateOpen(true)}>{workItemCurrentRate(db.workItemRateEvents, definition.id, workItemUnit(definition)) === undefined ? "Set rate" : "Edit rate"}</Button>
    <Button variant="secondary" onClick={() => setEditingFields(true)}>Edit fields</Button>
  </>;
  return <div className="work-records-page">
    {inSheet ? <div className="work-item-sheet-heading"><h3>Entries</h3>
      {(canEdit || canConfigureRate) && <div className="work-log-heading-actions">{management}{addEntry}</div>}</div> :
      <><RegisterHeader title={definition.name} description="Record and review quantities for this work item."
        dateControl={linkedDate ? null : undefined} />
        <RegisterToolbar action={addEntry} secondaryActions={management} /></>}
    <div className="metric-record-toolbar">{!inSheet && <Link href="/work-log">Work Sheet</Link>}
      {linkedDate ? <div className="report-linked-date" role="status">
        <span>Daily report · <strong>{displayDate(linkedDate)}</strong></span>
        <Link href={dashboardReportHref(definition.projectId, linkedDate, workspaceHome(canViewSummaries))}>← Daily report</Link>
        <Link href={`/work-log?item=${encodeURIComponent(definition.id)}`}>Use usual filters</Link>
      </div> : null}
    </div>
    <Table register className="work-records-table" rows={entries} empty={linkedDate ? `No entries for ${displayDate(linkedDate)}.` : "No entries for this period."}
      rowView={{ label: row => `View ${definition.name} ${displayDate(row.date)}`, open: setView }}
      recordList={linkedDate ? undefined : { totalCount: viewableRecordCount(activeEntries, minimumDate), periodCount: entries.length,
        onClear: () => {}, onChangePeriod: openReportingPeriodSelector }}
      action={!linkedDate && canEdit ? <Button onClick={() => setEditing("new")}>Add entry</Button> : undefined}
      columns={[{ title: "Date", render: row => displayDate(row.date) },
        { title: "Quantity executed", className: "numeric-column", render: row =>
          <><strong>{workEntryQuantity(row)}</strong>{" "}<span className="work-unit">{workEntryUnit(row)}</span></> },
        { title: "Remarks", render: row => entryParameterValues(row)[WORK_REMARKS] || "—" }]} />
    {canViewWorkValues && priced.length > 0 && <div className="work-item-valuation"><strong>Recorded value in this period</strong>
      {priced.map((line, index) => <p key={`${line.unit}:${line.rate}:${index}`}><span>{number(line.quantity ?? 0)} {line.unit} · {line.rate === null ? "No rate" : `${money(line.rate)} per unit`}</span>
        <strong>{line.value === null ? "—" : money(line.value)}</strong></p>)}
    </div>}
    {view && <WorkEntryDetails definition={definition} record={view} canEdit={canEdit}
      onClose={() => setView(null)} onEdit={() => { setEditing(view); setView(null); }} />}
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
  const [initial] = useState(() => {
    const values = entry ? entryParameterValues(entry) : {};
    return { date: entry?.date ?? businessDay(), quantity: values[WORK_QUANTITY] ?? "", remarks: values[WORK_REMARKS] ?? "" };
  });
  const [date, setDate] = useState(initial.date);
  const [quantity, setQuantity] = useState(initial.quantity);
  const [remarks, setRemarks] = useState(initial.remarks);
  const [quantityRequired, setQuantityRequired] = useState(false);
  const changed = date !== initial.date || quantity !== initial.quantity || remarks !== initial.remarks;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const unit = (entry?.definition ?? definition).parameters?.find(field => field.id === WORK_QUANTITY)?.unit ?? "";
  const quantityError = quantity.trim() && Number.isFinite(Number(quantity)) && Number(quantity) < 0
    ? WORK_QUANTITY_NONNEGATIVE_MESSAGE : "";
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    setError("");
    const missingQuantity = quantity.trim() === "" || !Number.isFinite(Number(quantity));
    setQuantityRequired(missingQuantity);
    if (missingQuantity || quantityError) {
      focusInvalidField(event.currentTarget);
      return;
    }
    try {
      window.check(date);
      const stamp = new Date().toISOString();
      const parsed = customTrackingEntrySchema.parse({ id, projectId: definition.projectId, definitionId: definition.id,
        definition: entry?.definition ?? customMetricSnapshot(definition), date, value: "",
        values: { ...(entry ? entryParameterValues(entry) : {}), [WORK_QUANTITY]: quantity, [WORK_REMARKS]: remarks, [WORK_REMOVED]: "No" },
        createdAt: entry?.createdAt ?? stamp, updatedAt: stamp });
      submitting.current = true; setBusy(true); await saveOperationalRecord("customTrackingEntries", parsed);
      toast.success(entry ? "Entry updated." : "Entry added."); onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save the entry."); }
    finally { submitting.current = false; setBusy(false); }
  }
  return <Modal open title={entry ? `Edit ${definition.name} entry` : `Add ${definition.name} entry`} description="Record the quantity executed on one date." onClose={onClose}
    onBeforeClose={() => !submitting.current} hasUnsavedChanges={changed}>
    <form className="record-form" onSubmit={submit}><EntryWindowNotice record={entry} date={date} />
      <fieldset disabled={busy || window.locked} className="metric-form-fields">
        <Field label="Date" required><DateInput required {...window.dateProps} value={date} onChange={setDate} /></Field>
        <Field label={`Quantity executed${unit ? ` (${unit})` : ""}`} required error={quantityError || (quantityRequired ? "Enter a valid quantity." : undefined)}>
          <input type="number" step="any" required value={quantity} onChange={e => {
            setQuantity(e.target.value);
            setQuantityRequired(false);
          }} /></Field>
        <Field label="Remarks"><textarea rows={3} maxLength={2000} value={remarks} onChange={e => setRemarks(e.target.value)} /></Field>
      </fieldset>{error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions"><ModalDismiss><Button type="button" variant="secondary" disabled={busy}>Cancel</Button></ModalDismiss><Button type="submit" disabled={busy || window.locked}>{busy ? "Saving…" : "Save entry"}</Button></div>
    </form>
  </Modal>;
}

function WorkSheetBatch({ items, initialDate, onClose }: {
  items: CustomTrackingDefinition[]; initialDate?: string; onClose: () => void;
}) {
  const { db, saveOperationalRecord } = useStore();
  return <DailyBatchEntry title="Record daily work quantities" initialDate={initialDate} onClose={onClose}
    empty="No work items are available to record."
    candidates={date => items.map(definition => {
      const count = db.customTrackingEntries.filter(row => row.projectId === definition.projectId &&
        row.definitionId === definition.id && row.date === date && entryParameterValues(row)[WORK_REMOVED] !== "Yes").length;
      return { id: definition.id, label: definition.name, definition,
        existing: count ? `${count} already recorded · a new quantity creates a separate entry` : undefined };
    })}
    selected={(draft: string) => draft.trim() !== ""}
    renderFields={(row, quantity, change) => <Field label={`Quantity for ${row.label} (${workItemUnit(row.definition)})`}>
      <input type="number" min="0" step="any" inputMode="decimal" value={quantity ?? ""} onChange={event => change(event.target.value)} />
    </Field>}
    prepare={(row, quantity, date, id) => {
      if (!Number.isFinite(Number(quantity))) throw new Error("Enter a valid quantity.");
      if (Number(quantity) < 0) throw new Error(WORK_QUANTITY_NONNEGATIVE_MESSAGE);
      const stamp = new Date().toISOString();
      const record = customTrackingEntrySchema.parse({ id, projectId: row.definition.projectId, definitionId: row.id,
        definition: customMetricSnapshot(row.definition), date, value: "",
        values: { [WORK_QUANTITY]: quantity, [WORK_REMARKS]: "", [WORK_REMOVED]: "No" }, createdAt: stamp, updatedAt: stamp });
      return () => saveOperationalRecord("customTrackingEntries", record);
    }} />;
}
