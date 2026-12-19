"use client";

import { DateInput } from "./date-input";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ListChecks, Plus } from "lucide-react";
import { toast } from "sonner";
import { businessDay } from "@/lib/entry-edit-window";
import { displayDate, inRange } from "@/lib/format";
import { newId } from "@/lib/id";
import { applicableStoreItems, savedStoreUsage, type ChecklistItem } from "@/lib/store-checklist";
import { type VersionedTrackingEntry } from "@/lib/versioned-tracking";
import type { RecordFor } from "@/lib/models";
import { useStore } from "./store";
import { useEntryWindow } from "./entry-edit-window";
import { Badge, Button, Empty, Field, Modal, SearchInput, Table, UnsavedChangesPrompt } from "./ui";
import { RegisterHeader, RegisterToolbar } from "./overview-header";
import { SmartSelect } from "./smart-select";
import { DailyBatchEntry } from "./daily-batch-entry";
import { RecordViewActions } from "./record-view-actions";
import { storeItemStatuses } from "@/lib/operations-models";
import { withReportingPeriod } from "@/lib/reporting-period";
import { replaceRegisterQuery } from "./register-navigation";
import { viewableRecordCount } from "@/lib/record-list-state";
import { openReportingPeriodSelector, ReportingPeriodGate, useReportingPeriod } from "./reporting-period";

type StoreItem = RecordFor<"storeItems">;
type Usage = RecordFor<"storeUsage">;
type Lookup = { key: string; items: ChecklistItem[]; error: string };

export function useStoreChecklistItems(projectId: string) {
  const { db, mode, selection, supabase } = useStore();
  const [attempt, setAttempt] = useState(0);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const key = `${selection.companyId}:${projectId}:${attempt}`;
  useEffect(() => {
    if (mode !== "supabase" || !selection.companyId || !projectId) return;
    let current = true;
    supabase.rpc("store_usage_items", { target_project_id: projectId }).then(({ data, error }) => {
      if (!current) return;
      if (error) { setLookup({ key, items: [], error: error.message }); return; }
      if (!Array.isArray(data) || data.some(row => !row.id || !row.name || !row.created_at)) {
        setLookup({ key, items: [], error: "The site item list could not be read." }); return;
      }
      setLookup({ key, items: data.map(row => ({
        id: row.id, name: row.name, status: row.status, createdAt: row.created_at,
      })), error: "" });
    });
    return () => { current = false; };
  }, [mode, selection.companyId, projectId, supabase, key]);
  const demoItems: ChecklistItem[] = mode === "supabase" ? [] : db.storeItems
    .filter(item => item.projectId === projectId)
    .map(item => ({ id: item.id, name: item.name, status: item.status, createdAt: item.createdAt }));
  return mode === "supabase" ? {
    items: lookup?.key === key ? lookup.items : [],
    loading: lookup?.key !== key,
    error: lookup?.key === key ? lookup.error : "",
    retry: () => setAttempt(value => value + 1),
  } : { items: demoItems, loading: false, error: "", retry: () => {} };
}

const usageLabel = (used: Usage["used"]) => used === "Yes" ? "Used" : "Not used";

export function StoresChecklistPage({ projectId }: { projectId: string }) {
  const { db, role, readOnly, trackingMetricIds, trackingViewMetricIds, deleteOperationalRecord } = useStore();
  const router = useRouter();
  const params = useSearchParams();
  const currentPeriod = useReportingPeriod();
  const [itemSearch, setItemSearch] = useState("");
  const [usageSearch, setUsageSearch] = useState("");
  const [itemEditor, setItemEditor] = useState<StoreItem | "new" | null>(null);
  const [batch, setBatch] = useState(false);
  const [usageEditor, setUsageEditor] = useState<Usage | "new" | null>(null);
  const [viewItem, setViewItem] = useState<StoreItem | null>(null);
  const [viewUsage, setViewUsage] = useState<Usage | null>(null);
  const [olderRecordsOpen, setOlderRecordsOpen] = useState(false);
  const [olderRecord, setOlderRecord] = useState<VersionedTrackingEntry | null>(null);
  const lookup = useStoreChecklistItems(projectId);
  const viewIds = trackingViewMetricIds ?? trackingMetricIds;
  const canViewUsage = viewIds === null || viewIds.includes("stores");
  const canViewItems = viewIds === null || viewIds.includes("store-items");
  const canSaveUsage = canViewUsage && !readOnly && (trackingMetricIds === null || trackingMetricIds.includes("stores"));
  const canManageItems = canViewItems && !readOnly && (role === "Super Admin" || trackingMetricIds?.includes("store-items"));
  const tab = canViewUsage && (params.get("tab") === "usage" || !canViewItems) ? "usage" : "items";

  function changeTab(next: "items" | "usage") {
    const query = new URLSearchParams(params.toString());
    query.set("tab", next);
    router.replace(`/stores?${query}`, { scroll: false });
  }
  const itemFilter = params.get("itemId") ?? "";
  const allUsage = useMemo(() => savedStoreUsage(db, projectId), [db, projectId]);
  const compatibleIds = new Set(allUsage.map(row => row.versionedEntryId).filter(Boolean));
  const olderRecords = db.defaultTrackingEntries.filter(row => row.projectId === projectId && row.metricId === "stores" && !compatibleIds.has(row.id))
    .filter(row => (!itemFilter || row.values.storeItemId === itemFilter) && inRange(row.date, currentPeriod.from, currentPeriod.to))
    .toSorted((a, b) => b.date.localeCompare(a.date));
  const items = db.storeItems.filter(item => item.projectId === projectId)
    .toSorted((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const definitions = new Map(lookup.items.map(item => [item.id, item.name]));
  const nameOf = (id: string) => definitions.get(id) ?? items.find(item => item.id === id)?.name ?? "Historical store item";
  const itemRows = items.filter(item => item.name.toLowerCase().includes(itemSearch.trim().toLowerCase()));
  const periodRows = allUsage.filter(row => inRange(row.date, currentPeriod.from, currentPeriod.to));
  const usageRows = periodRows.filter(row => (!itemFilter || row.storeItemId === itemFilter) &&
    [nameOf(row.storeItemId), displayDate(row.date), usageLabel(row.used)]
      .some(value => value.toLowerCase().includes(usageSearch.trim().toLowerCase())));
  const selectedItemName = itemFilter ? definitions.get(itemFilter) ?? items.find(item => item.id === itemFilter)?.name ??
    (allUsage.some(row => row.storeItemId === itemFilter) ? "Historical store item" : "Unavailable item") : "";
  const clearItem = () => replaceRegisterQuery(params => params.delete("itemId"));
  const usageTitle = (row: Usage) => `${nameOf(row.storeItemId)} on ${displayDate(row.date)}`;
  const closeItemEditor = () => { setItemEditor(null); lookup.retry(); };

  return <div className="stores-register">
    <RegisterHeader title="Stores" description="List your site tools and equipment and record their daily use."
      dateControl={tab === "usage" ? undefined : null} />
    {!canViewItems && !canViewUsage ? <Empty title="Stores unavailable" description="Ask your site administrator for access." /> : <>
      <RegisterToolbar
        search={tab === "items" ? <SearchInput value={itemSearch} onChange={setItemSearch} placeholder="Search items…" />
          : <SearchInput value={usageSearch} onChange={setUsageSearch} placeholder="Search usage…" />}
        searchAside={<div className="module-tabs register-toolbar-toggle" role="tablist" aria-label="Stores sections">
          {canViewItems && <button type="button" role="tab" aria-selected={tab === "items"} className={tab === "items" ? "selected" : ""}
            onClick={() => changeTab("items")}>Items</button>}
          {canViewUsage && <button type="button" role="tab" aria-selected={tab === "usage"} className={tab === "usage" ? "selected" : ""}
            onClick={() => changeTab("usage")}>Usage</button>}
        </div>}
        secondaryActions={tab === "usage" && canSaveUsage && <Button variant="secondary" className="register-compress-secondary" aria-label="Daily batch" onClick={() => setBatch(true)}><ListChecks size={15} aria-hidden="true" /><span>Daily batch</span></Button>}
        action={tab === "items"
          ? canManageItems && <Button onClick={() => setItemEditor("new")}><Plus size={16} />Add item</Button>
          : canSaveUsage && <Button onClick={() => setUsageEditor("new")}><Plus size={16} />Record usage</Button>}
      />
      {tab === "items" ? <>
        <Table key={itemSearch} className="stores-items-table work-value-table" rows={itemRows} recordNoun="item" showAdditionalFields={false}
          recordList={{ totalCount: items.length, periodCount: items.length, onClear: () => setItemSearch("") }}
          rowView={{ label: item => `View ${item.name}`, open: setViewItem }}
          columns={[
            { title: "Sl. No.", render: (_item, index) => index + 1 },
            { title: "Item", render: item => item.name },
            { title: "Status", render: item => <Badge>{item.status}</Badge> },
          ]} />
      </> : <ReportingPeriodGate>
        {selectedItemName && <div className="metric-record-toolbar">
          <span>Item: <strong>{selectedItemName}</strong></span>
          <button type="button" className="work-item-open" onClick={clearItem}>Show all items</button>
        </div>}
        <Table key={`${currentPeriod.from}:${currentPeriod.to}:${itemFilter}:${usageSearch}`} className="stores-usage-table work-value-table" rows={usageRows}
          showAdditionalFields={false}
          recordList={{ totalCount: viewableRecordCount(allUsage, currentPeriod.minimumDate), periodCount: periodRows.length,
            onClear: () => { setUsageSearch(""); clearItem(); }, onChangePeriod: openReportingPeriodSelector }}
          action={canSaveUsage && <Button variant="secondary" onClick={() => setUsageEditor("new")}>Record first usage</Button>}
          rowView={{ label: row => `View usage for ${usageTitle(row)}`, open: setViewUsage }}
          columns={[
            { title: "Sl. No.", render: (_row, index) => index + 1 },
            { title: "Date", render: row => displayDate(row.date) },
            { title: "Item", render: row => nameOf(row.storeItemId) },
            { title: "Usage", render: row => usageLabel(row.used) },
          ]} />
        {olderRecords.length > 0 && <button type="button" className="work-item-open" onClick={() => setOlderRecordsOpen(true)}>Earlier configured store records</button>}
      </ReportingPeriodGate>}
    </>}
    {itemEditor && <StoreItemForm projectId={projectId} existing={itemEditor === "new" ? undefined : itemEditor} onClose={closeItemEditor} />}
    {batch && canSaveUsage && <StoreUsageBatch projectId={projectId} lookup={lookup} usage={allUsage} onClose={() => setBatch(false)} />}
    {usageEditor && <StoreUsageForm projectId={projectId} lookup={lookup} usage={allUsage} initialItemId={itemFilter}
      existing={usageEditor === "new" ? undefined : usageEditor} onClose={() => setUsageEditor(null)} />}
    {viewItem && <Modal open title={viewItem.name} description={null} onClose={() => setViewItem(null)}>
      <dl className="details">
        <div><dt>Status</dt><dd><Badge>{viewItem.status}</Badge></dd></div>
        {viewItem.category && <div><dt>Category</dt><dd>{viewItem.category}</dd></div>}
        {viewItem.specification && <div><dt>Specification</dt><dd>{viewItem.specification}</dd></div>}
        {viewItem.totalQuantity > 0 && <div><dt>Quantity owned</dt><dd>{viewItem.totalQuantity} {viewItem.unit}</dd></div>}
        {viewItem.notes && <div><dt>Notes</dt><dd>{viewItem.notes}</dd></div>}
      </dl>
      {canViewUsage && <Link className="work-item-open" onClick={() => setViewItem(null)}
        href={withReportingPeriod(`/stores?tab=usage&itemId=${encodeURIComponent(viewItem.id)}`, currentPeriod.period)}>View usage history</Link>}
      <RecordViewActions record={viewItem} onClose={() => setViewItem(null)} deleteTitle={`Delete ${viewItem.name}?`}
        deleteDescription="Items with saved usage history are protected. You can change their status instead."
        onEdit={canManageItems ? () => { setItemEditor(viewItem); setViewItem(null); } : undefined}
        onDelete={canManageItems ? async () => { await deleteOperationalRecord("storeItems", viewItem.id); lookup.retry(); } : undefined} />
    </Modal>}
    {viewUsage && <Modal open title={usageTitle(viewUsage)} description="Saved store usage." onClose={() => setViewUsage(null)}>
      <dl className="details">
        <div><dt>Usage</dt><dd>{usageLabel(viewUsage.used)}</dd></div>
        {viewUsage.quantity !== null && <div><dt>Quantity used</dt><dd>{viewUsage.quantity}</dd></div>}
        {viewUsage.team && <div><dt>Team</dt><dd>{viewUsage.team}</dd></div>}
        {viewUsage.workArea && <div><dt>Area</dt><dd>{viewUsage.workArea}</dd></div>}
        {viewUsage.notes && <div><dt>Notes</dt><dd>{viewUsage.notes}</dd></div>}
        {db.defaultTrackingEntries.find(row => row.id === viewUsage.versionedEntryId)?.definition.parameters
          .filter(field => !["date", "storeItemId", "used", "quantity", "team", "workArea", "notes"].includes(field.id))
          .map(field => <div key={field.id}><dt>{field.name}</dt><dd>{db.defaultTrackingEntries.find(row => row.id === viewUsage.versionedEntryId)?.values[field.id] || "—"}</dd></div>)}
      </dl>
      <RecordViewActions record={viewUsage} deleteTitle={`Delete store usage for ${usageTitle(viewUsage)}?`} onClose={() => setViewUsage(null)}
        onEdit={canSaveUsage ? () => { setUsageEditor(viewUsage); setViewUsage(null); } : undefined}
        onDelete={canSaveUsage ? () => viewUsage.versionedEntryId
          ? deleteOperationalRecord("defaultTrackingEntries", viewUsage.versionedEntryId)
          : deleteOperationalRecord("storeUsage", viewUsage.id) : undefined} />
    </Modal>}
    {olderRecordsOpen && <Modal open title="Earlier configured store records" description="Saved records keep their original fields and values." onClose={() => setOlderRecordsOpen(false)}>
      <Table rows={olderRecords} empty="No earlier records." rowView={{ label: row => `View store record on ${displayDate(row.date)}`, open: setOlderRecord }}
        columns={[{ title: "Date", render: row => displayDate(row.date) },
          { title: "Record", render: row => row.values.storeItemId ? nameOf(row.values.storeItemId) : "Store record" }]} />
    </Modal>}
    {olderRecord && <Modal open title={`Store record · ${displayDate(olderRecord.date)}`} description={null} onClose={() => setOlderRecord(null)}>
      <dl className="details">{olderRecord.definition.parameters.map(field => <div key={field.id}><dt>{field.name}</dt><dd>{olderRecord.values[field.id] || "—"}</dd></div>)}</dl>
      <RecordViewActions record={olderRecord} onClose={() => setOlderRecord(null)} />
    </Modal>}
  </div>;
}

function StoreItemForm({ projectId, existing, onClose }: { projectId: string; existing?: StoreItem; onClose: () => void }) {
  const { db, saveOperationalRecord } = useStore();
  const [name, setName] = useState(existing?.name ?? "");
  const [status, setStatus] = useState<StoreItem["status"]>(existing?.status ?? "Active");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) { setError("Enter an item name."); return; }
    if (db.storeItems.some(item => item.projectId === projectId && item.id !== existing?.id && item.name.toLowerCase() === trimmed.toLowerCase())) {
      setError("An item with this name already exists on this site."); return;
    }
    const stamp = new Date().toISOString();
    setBusy(true); setError("");
    try {
      await saveOperationalRecord("storeItems", { ...(existing ?? { id: newId(), projectId,
        category: "", specification: "", totalQuantity: 0, unit: "Nos", notes: "", createdAt: stamp }),
        name: trimmed, status, updatedAt: stamp });
      toast.success(existing ? "Store item updated." : "Store item added.");
      onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save the item."); }
    finally { setBusy(false); }
  }
  return <Modal open title={existing ? "Edit item" : "Add item"} onClose={onClose} onBeforeClose={() => !busy}>
    <form className="record-form" onSubmit={submit}>
      <Field label="Item name" required error={error}><input required maxLength={200} value={name} onChange={event => setName(event.target.value)} /></Field>
      <Field label="Status" required><SmartSelect value={status} onChange={event => setStatus(event.target.value as StoreItem["status"])}>
        {storeItemStatuses.map(value => <option key={value}>{value}</option>)}
      </SmartSelect></Field>
      <div className="form-actions"><Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={busy || !name.trim()}>{busy ? "Saving…" : existing ? "Save item" : "Add item"}</Button></div>
    </form>
  </Modal>;
}

function StoreUsageForm({ projectId, lookup, usage, initialItemId, existing, onClose }: {
  projectId: string; lookup: ReturnType<typeof useStoreChecklistItems>; usage: Usage[];
  initialItemId: string; existing?: Usage; onClose: () => void;
}) {
  const { db, saveOperationalRecord } = useStore();
  const [date, setDate] = useState(existing?.date ?? businessDay());
  const [itemId, setItemId] = useState(existing?.storeItemId ?? initialItemId);
  const prior = existing ?? usage.find(row => row.storeItemId === itemId && row.date === date);
  const [draft, setDraft] = useState<Usage["used"] | "">("");
  const used = draft || prior?.used || "";
  const [id] = useState(newId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [discard, setDiscard] = useState(false);
  const entryWindow = useEntryWindow(prior);
  const applicable = applicableStoreItems(lookup.items, usage, projectId, date);
  const canSave = !!date && !!itemId && !!used && (prior || applicable.some(item => item.id === itemId));
  const checkClose = () => {
    if (busy) return false;
    if (draft && draft !== prior?.used) { setDiscard(true); return false; }
    return true;
  };
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSave || !used || busy) return;
    setBusy(true); setError("");
    try {
      entryWindow.check(date);
      const stamp = new Date().toISOString();
      const source = prior?.versionedEntryId ? db.defaultTrackingEntries.find(row => row.id === prior.versionedEntryId) : undefined;
      if (source) {
        await saveOperationalRecord("defaultTrackingEntries", {
          ...source, values: { ...source.values, used }, updatedAt: stamp,
        });
      } else {
        await saveOperationalRecord("storeUsage", { ...(prior ?? { id, projectId, storeItemId: itemId, date,
          quantity: null, team: "", workArea: "", notes: "", createdAt: stamp }),
          used, updatedAt: stamp });
      }
      toast.success("Store usage saved.");
      onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save store usage."); }
    finally { setBusy(false); }
  }
  return <Modal open title={prior ? "Edit usage" : "Record usage"} onClose={onClose} onBeforeClose={checkClose}>
    <form className="record-form" onSubmit={submit}>
      <Field label="Date" required><DateInput required value={date} {...entryWindow.dateProps} readOnly={!!existing || entryWindow.dateProps.readOnly}
        onChange={day => { setDate(day); setDraft(""); }} /></Field>
      <Field label="Item" required><SmartSelect value={itemId} disabled={!!existing || lookup.loading || !!lookup.error} onChange={event => {
        setItemId(event.target.value); setDraft("");
      }}>
        <option value="">Select item</option>
        {itemId && !applicable.some(item => item.id === itemId) && <option value={itemId}>{lookup.items.find(item => item.id === itemId)?.name ?? "Historical store item"}</option>}
        {applicable.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
      </SmartSelect></Field>
      {lookup.loading && <p role="status">Loading store items…</p>}
      {lookup.error && <p className="form-error" role="alert">{lookup.error} <button type="button" className="work-item-open" onClick={lookup.retry}>Retry</button></p>}
      <Field label="Usage" required><SmartSelect value={used} onChange={event => setDraft(event.target.value as Usage["used"] | "")}>
        <option value="">Select usage</option><option value="Yes">Used</option><option value="No">Not used</option>
      </SmartSelect></Field>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions"><Button type="button" variant="secondary" disabled={busy} onClick={() => { if (checkClose()) onClose(); }}>Cancel</Button>
        <Button type="submit" disabled={!canSave || busy || entryWindow.locked}>{busy ? "Saving…" : "Save usage"}</Button></div>
    </form>
    <UnsavedChangesPrompt open={discard} onStay={() => setDiscard(false)} onDiscard={onClose} />
  </Modal>;
}

function StoreUsageBatch({ projectId, lookup, usage, onClose }: {
  projectId: string;
  lookup: ReturnType<typeof useStoreChecklistItems>;
  usage: Usage[];
  onClose: () => void;
}) {
  const { db, saveOperationalRecord } = useStore();
  const configured = db.defaultTrackingEntries.filter(row => row.projectId === projectId && row.metricId === "stores");
  return <DailyBatchEntry title="Record daily store usage" onClose={onClose} empty="No active items for this date."
    unavailable={lookup.loading ? <p className="hint" role="status">Loading store items…</p> :
      lookup.error ? <div className="info-note" role="alert"><p>{lookup.error}</p>
        <Button type="button" variant="secondary" onClick={lookup.retry}>Retry</Button></div> : undefined}
    candidates={date => applicableStoreItems(lookup.items, usage, projectId, date).map(item => {
      const saved = usage.find(row => row.date === date && row.storeItemId === item.id);
      const hasConfigured = configured.some(row => row.date === date && row.values.storeItemId === item.id);
      return { id: item.id, label: item.name, readOnly: !!saved || hasConfigured,
        existing: saved ? `Already recorded · ${usageLabel(saved.used)}` : hasConfigured ? "Already recorded" : undefined };
    })}
    selected={(draft: Usage["used"] | "") => !!draft}
    renderFields={(row, value, change) => <Field label={`Usage for ${row.label}`}>
      <SmartSelect value={value ?? ""} onChange={event => change(event.target.value as Usage["used"] | "")}>
        <option value="">Leave unmarked</option><option value="Yes">Used</option><option value="No">Not used</option>
      </SmartSelect>
    </Field>}
    prepare={(row, value, date, id) => {
      if (value !== "Yes" && value !== "No") throw new Error("Choose Used or Not used.");
      const stamp = new Date().toISOString();
      return () => saveOperationalRecord("storeUsage", { id, projectId, storeItemId: row.id, date, used: value,
        quantity: null, team: "", workArea: "", notes: "", createdAt: stamp, updatedAt: stamp });
    }} />;
}
