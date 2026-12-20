"use client";

import { DateInput } from "./date-input";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useId, useRef, useState } from "react";
import { ListChecks, Plus } from "lucide-react";
import { toast } from "sonner";
import { businessDay } from "@/lib/entry-edit-window";
import { customMetricSnapshot, customTrackingEntrySchema, entryParameterValues, type CustomTrackingDefinition, type CustomTrackingEntry } from "@/lib/custom-tracking";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { displayDate, inRange, money } from "@/lib/format";
import { formatQuantity } from "@/lib/quantity-display";
import { newId } from "@/lib/id";
import { canWrite } from "@/lib/permissions";
import { visibleWorkItems } from "@/lib/work-item-selection";
import { workEntryUnit, workItemPricedTotalsForRange, workItemRatesForSite, workItemUnit, WORK_QUANTITY, WORK_QUANTITY_NONNEGATIVE_MESSAGE, WORK_REMARKS, WORK_REMOVED } from "@/lib/work-sheet";
import { dashboardReportHref, reportLinkedDate } from "@/lib/daily-report-navigation";
import { RecordViewActions } from "./record-view-actions";
import { useEntryWindow, EntryWindowNotice } from "./entry-edit-window";
import { RegisterHeader, RegisterToolbar } from "./overview-header";
import { openReportingPeriodSelector, useReportingPeriod } from "./reporting-period";
import { viewableRecordCount } from "@/lib/record-list-state";
import { useStore } from "./store";
import { workspaceHome } from "@/lib/workspace-access";
import { replaceRegisterQuery, useRegisterNavigation } from "./register-navigation";
import { Button, Field, focusInvalidField, Modal, ModalDismiss, RecordRowTrigger, SearchInput, Table } from "./ui";
import { useReportEntryLink } from "./report-entry-link";
import { DailyBatchEntry } from "./daily-batch-entry";
import { WorkItemForm } from "./work-item-form";

export function WorkSheetPage({ projectId, onOpenHistory }: { projectId: string; onOpenHistory: () => void }) {
  const { db, role, readOnly, trackingViewMetricIds, trackingMetricIds, canViewSummaries, canViewWorkValues } = useStore();
  const params = useSearchParams();
  const period = useReportingPeriod();
  const linkedDate = params.get("registerActivity") === "1" ? null : reportLinkedDate(params, projectId);
  const from = linkedDate ?? period.from;
  const to = linkedDate ?? period.to;
  const request = useReportEntryLink(projectId);
  const [batch, setBatch] = useState(false);
  const { search, setSearch, detailId, openDetail, closeDetail, scope } = useRegisterNavigation(projectId);
  const [entryForm, setEntryForm] = useState<{ projectId: string; record?: CustomTrackingEntry } | null>(null);
  const [activeTab, setActiveTab] = useState<"entries" | "items">(() =>
    params.get("tab") === "items" ? "items" : "entries");
  const [itemSearch, setItemSearch] = useState("");
  const [itemEditor, setItemEditor] = useState<{ projectId: string; itemId?: string } | null>(null);
  const tabId = useId();
  const config = defaultMetricConfiguration(db, projectId, "work-log");
  const viewMetricIds = trackingViewMetricIds ?? trackingMetricIds;
  const items = visibleWorkItems(db, projectId, viewMetricIds);
  const itemId = params.get("item");
  const selectedItem = items.find(item => item.definition.id === itemId);
  const dropFilters = (...keys: string[]) => replaceRegisterQuery(query => keys.forEach(key => query.delete(key)));
  const historical = db.defaultTrackingEntries.filter(entry => entry.projectId === projectId && entry.metricId === "work-log");
  const canViewHistory = viewMetricIds === null || viewMetricIds.includes("work-log");
  const isAdmin = role === "Super Admin";
  const canConfigure = isAdmin && !readOnly;
  const showItems = isAdmin && activeTab === "items";
  const itemTerm = itemSearch.trim().toLowerCase();
  const displayedItems = items.filter(item => item.label.toLowerCase().includes(itemTerm));
  const canRecord = (definition: CustomTrackingDefinition) => !readOnly && canWrite(role, "customTrackingEntries") &&
    (trackingMetricIds === null || trackingMetricIds.includes(`custom:${definition.id}`));
  const available = items.filter(item => (!itemId || item.definition.id === itemId) && canRecord(item.definition));
  const entryItems = entryForm?.record
    ? items.filter(item => item.definition.id === entryForm.record?.definitionId && canRecord(item.definition))
    : available;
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
  const openEntry = () => setEntryForm({ projectId });
  const rateRequested = canConfigure && params.get("rate") === "1" && selectedItem;
  const editor = itemEditor?.projectId === projectId ? itemEditor : null;
  const editDefinition = editor?.itemId ? byId.get(editor.itemId)?.definition : rateRequested ? rateRequested.definition : undefined;
  const rateFor = workItemRatesForSite(canViewWorkValues ? db.workItemRateEvents : [], projectId);
  const closeItemEditor = () => {
    setItemEditor(null);
    if (rateRequested) dropFilters("rate", "unit");
  };
  return <div className="work-records-page work-sheet-page">
    <RegisterHeader title={config.name}
      description={showItems
        ? "Set up the work your team will measure and choose its units."
        : "Record quantities completed against each work item."}
      dateControl={linkedDate ? null : undefined} />
    <RegisterToolbar
      search={showItems
        ? <SearchInput value={itemSearch} onChange={setItemSearch} placeholder="Search work items…" />
        : <SearchInput value={search} onChange={setSearch} placeholder="Search work entries…" />}
      searchAside={isAdmin && <div className="module-tabs register-toolbar-toggle" role="tablist" aria-label="Work Sheet sections"
        onKeyDown={event => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === "Home" ? "entries" : event.key === "End" ? "items" : showItems ? "entries" : "items";
          setActiveTab(next);
          event.currentTarget.querySelector<HTMLButtonElement>(`[data-work-sheet-tab="${next}"]`)?.focus();
        }}>
        {(["entries", "items"] as const).map(tab => <button type="button" key={tab} role="tab"
          id={`${tabId}-${tab}-tab`} aria-controls={`${tabId}-${tab}-panel`}
          aria-selected={activeTab === tab} tabIndex={activeTab === tab ? 0 : -1}
          className={activeTab === tab ? "selected" : ""} data-work-sheet-tab={tab} onClick={() => setActiveTab(tab)}>
          {tab === "entries" ? "Entries" : "Work items"}
        </button>)}
      </div>}
      secondaryActions={!showItems && available.length > 0 && <Button variant="secondary" className="register-compress-secondary" aria-label="Daily batch" onClick={() => setBatch(true)}><ListChecks size={15} aria-hidden="true" /><span>Daily batch</span></Button>}
      action={showItems
        ? canConfigure && <Button onClick={() => setItemEditor({ projectId })}><Plus size={16} />Add work item</Button>
        : available.length > 0 && <Button onClick={openEntry}><Plus size={16} />Add entry</Button>} />
    <div role={isAdmin ? "tabpanel" : undefined} id={isAdmin ? `${tabId}-entries-panel` : undefined}
      aria-labelledby={isAdmin ? `${tabId}-entries-tab` : undefined} hidden={showItems}>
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
      <p>{canConfigure ? "Add a work item in the Work items tab to begin recording quantities." : "A site administrator can add work items here."}</p>
    </div> : <Table key={filters} className="work-sheet-register work-value-table"
      rows={rows} showAdditionalFields={false}
      recordList={{ totalCount: viewableRecordCount(allRows.map(row => row.record), period.minimumDate),
        periodCount: periodRows.length, history: { scope, filters },
        onClear: () => { setSearch(""); dropFilters("item", "rate", "unit"); }, onChangePeriod: openReportingPeriodSelector }}
      rowView={{ label: ({ item, record }) => `View ${item.label} on ${displayDate(record.date)}`, open: row => openDetail(row.id) }}
      action={available.length > 0 && <Button variant="secondary" onClick={openEntry}>Add entry</Button>}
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
    </div>
    {isAdmin && <div role="tabpanel" id={`${tabId}-items-panel`} aria-labelledby={`${tabId}-items-tab`} hidden={!showItems}>
      {displayedItems.length ? <div className="panel table-panel record-table-frame work-sheet-items-table">
        <div className="table-scroll"><table className="workspace-table">
          <thead><tr><th scope="col">Work item</th><th scope="col">Unit</th><th scope="col" className="numeric-column">Rate (₹/unit)</th></tr></thead>
          <tbody>{displayedItems.map(({ definition, label }) => {
            const unit = workItemUnit(definition);
            const rate = rateFor(definition.id, unit);
            return <tr key={definition.id} className={canConfigure ? "workspace-record-row" : undefined}>
              <td>{canConfigure && <RecordRowTrigger label={`Edit ${label}`} onOpen={() => setItemEditor({ projectId, itemId: definition.id })} />}{label}</td>
              <td className="work-unit">{unit || "—"}</td>
              <td className="numeric-column">{rate === undefined ? "—" : money(rate)}</td>
            </tr>;
          })}</tbody>
        </table></div>
      </div> : <div className="panel work-sheet-empty"><strong>{items.length ? "No matching work items" : "No work items yet"}</strong></div>}
    </div>}
    {(batch || request.date) && available.length > 0 && <WorkSheetBatch items={available.map(item => item.definition)}
      initialDate={request.date ?? linkedDate ?? undefined} onClose={() => { setBatch(false); request.dismiss(); }} />}
    {canConfigure && (editor && !editor.itemId || editDefinition) && <WorkItemForm key={`${projectId}:${editDefinition?.id ?? "new"}`}
      projectId={projectId} definition={editDefinition} requestedUnit={rateRequested ? params.get("unit") ?? "" : ""}
      onClose={closeItemEditor} onRemoved={() => { closeItemEditor(); if (itemId === editDefinition?.id) dropFilters("item"); }} />}
    {view && <WorkEntryDetails record={view.record} definition={view.item.definition} canEdit={canRecord(view.item.definition)}
      onClose={closeDetail} onEdit={() => { setEntryForm({ projectId, record: view.record }); closeDetail(); }} />}
    {entryForm?.projectId === projectId && entryItems.length > 0 &&
      <WorkItemEntryForm items={entryItems} entry={entryForm.record} onClose={() => setEntryForm(null)} />}
  </div>;
}

const workEntryQuantity = (row: CustomTrackingEntry) => formatQuantity(entryParameterValues(row)[WORK_QUANTITY]);

function WorkEntryDetails({ record, definition, canEdit, onClose, onEdit }: {
  record: CustomTrackingEntry; definition: CustomTrackingDefinition; canEdit: boolean;
  onClose: () => void; onEdit: () => void;
}) {
  const { db, canViewWorkValues, saveOperationalRecord } = useStore();
  const valuation = canViewWorkValues ? workItemPricedTotalsForRange(definition, [record],
    workItemRatesForSite(db.workItemRateEvents, record.projectId), "", "")[0] : undefined;
  return <Modal open title={`${definition.name} · ${displayDate(record.date)}`} description="Saved work entry." onClose={onClose}>
    <dl className="details">
      <div><dt>Date</dt><dd>{displayDate(record.date)}</dd></div>
      <div><dt>Quantity executed</dt><dd>{workEntryQuantity(record)} {workEntryUnit(record)}</dd></div>
      {canViewWorkValues && <>
        <div><dt>Rate (₹/unit)</dt><dd>{valuation?.rate == null ? "—" : money(valuation.rate)}</dd></div>
        <div><dt>Value (₹)</dt><dd>{valuation?.value == null ? "—" : money(valuation.value)}</dd></div>
      </>}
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

function WorkItemEntryForm({ items, entry, onClose }: {
  items: ReturnType<typeof visibleWorkItems>; entry?: CustomTrackingEntry; onClose: () => void;
}) {
  const { saveOperationalRecord } = useStore();
  const window = useEntryWindow(entry);
  const [id] = useState(() => entry?.id ?? newId());
  const [initial] = useState(() => {
    const values = entry ? entryParameterValues(entry) : {};
    return { date: entry?.date ?? businessDay(), quantity: values[WORK_QUANTITY] ?? "", remarks: values[WORK_REMARKS] ?? "" };
  });
  const [date, setDate] = useState(initial.date);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState(entry?.definitionId ?? (items.length === 1 ? items[0].definition.id : ""));
  const term = search.trim().toLowerCase();
  const matches = items.filter(item => item.label.toLowerCase().includes(term));
  const definition = items.find(item => item.definition.id === selectedId)?.definition;
  const selectedVisible = matches.some(item => item.definition.id === selectedId);
  const list = useRef<HTMLDivElement>(null);
  const [quantity, setQuantity] = useState(initial.quantity);
  const [remarks, setRemarks] = useState(initial.remarks);
  const [quantityRequired, setQuantityRequired] = useState(false);
  const changed = date !== initial.date || quantity !== initial.quantity || remarks !== initial.remarks;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const unit = entry?.definition ? workEntryUnit(entry) : definition ? workItemUnit(definition) : "";
  const missingQuantity = quantity.trim() === "" || !Number.isFinite(Number(quantity));
  const quantityError = !missingQuantity && Number(quantity) < 0 ? WORK_QUANTITY_NONNEGATIVE_MESSAGE : "";
  const invalidNewEntry = !entry && (!selectedVisible || !date || window.isDateLocked(date) || missingQuantity || !!quantityError);
  function chooseItem(next: CustomTrackingDefinition) {
    if (definition && unit !== workItemUnit(next)) {
      setQuantity("");
      setQuantityRequired(false);
    }
    setSelectedId(next.id);
  }
  function handlePickerKey(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || !(event.target instanceof HTMLInputElement)) return;
    if (event.target.type === "search" && (event.key === "ArrowDown" || event.key === "Enter")) {
      event.preventDefault();
      const first = list.current?.querySelector<HTMLInputElement>("input");
      first?.focus();
      if (event.key === "Enter" && matches.length === 1) first?.click();
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.target.click();
    }
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || !definition || invalidNewEntry) return;
    setError("");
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
  return <Modal open title={entry && definition ? `Edit ${definition.name} entry` : "Add work entry"}
    className={entry ? undefined : "custom-record-entry-modal work-sheet-entry-dialog"}
    description={entry ? "Record the quantity executed on one date." : null} onClose={onClose}
    onBeforeClose={() => !submitting.current} hasUnsavedChanges={changed}>
    <form className="record-form" onSubmit={submit}>
      <div className={entry ? undefined : "custom-record-entry-fields"}>
        <EntryWindowNotice record={entry} date={date} />
        <fieldset disabled={busy || window.locked} className="metric-form-fields">
          <Field label="Date" required><DateInput required {...window.dateProps} value={date} onChange={setDate} /></Field>
          {!entry && <div className="field work-entry-picker" onKeyDown={handlePickerKey}>
            <span>Work item <b>*</b></span>
            <SearchInput type="search" ariaLabel="Search work items" placeholder="Search work items…" value={search} onChange={setSearch} />
            <div ref={list} role="radiogroup" aria-label="Work item" aria-required="true" className="work-entry-options"
              style={{ "--work-entry-rows": Math.min(items.length, 4) } as React.CSSProperties}>
              {matches.map(item => <label key={item.definition.id}>
                <input type="radio" name="work-item" required value={item.definition.id}
                  checked={selectedId === item.definition.id} onChange={() => chooseItem(item.definition)} />
                <span>{item.label}</span>
                <span className="work-entry-unit">{workItemUnit(item.definition)}</span>
              </label>)}
              {!matches.length && <p className="hint" role="status">No matching work items</p>}
            </div>
          </div>}
          <Field label={`Quantity executed${unit ? ` (${unit})` : ""}`} required error={quantityError || (quantityRequired ? "Enter a valid quantity." : undefined)}>
            <input type="number" step="any" inputMode="decimal" required value={quantity} onChange={e => {
              setQuantity(e.target.value);
              setQuantityRequired(false);
            }} /></Field>
          <Field label="Remarks"><textarea rows={3} maxLength={2000} value={remarks} onChange={e => setRemarks(e.target.value)} /></Field>
        </fieldset>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <div className="form-actions">
        <ModalDismiss><Button type="button" variant="secondary" disabled={busy}>Cancel</Button></ModalDismiss>
        <Button type="submit" disabled={busy || window.locked || invalidNewEntry}>{busy ? "Saving…" : "Save entry"}</Button>
      </div>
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
