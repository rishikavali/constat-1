"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { businessDay, entryTimeError } from "@/lib/entry-edit-window";
import { displayDate } from "@/lib/format";
import { newId } from "@/lib/id";
import { applicableStoreItems, storeUsageDraftChanged, type ChecklistItem } from "@/lib/store-checklist";
import { projectVersionedEntries, type VersionedTrackingEntry } from "@/lib/versioned-tracking";
import type { RecordFor } from "@/lib/models";
import { useStore } from "./store";
import { useEntryWindow } from "./entry-edit-window";
import { Button, Confirm, Empty, Field, Modal, PageHeading, Table } from "./ui";
import { RecordForm } from "./record-form";

type StoreItem = RecordFor<"storeItems">;
type Usage = RecordFor<"storeUsage">;
type Lookup = { key: string; items: ChecklistItem[]; error: string };

function useStoreChecklistItems(projectId: string) {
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

const leaveMessage = "You have unsaved store usage changes. Leave without saving?";

export function StoresChecklistPage({ projectId, companyId }: { projectId: string; companyId: string }) {
  const { db, role, readOnly, trackingMetricIds, trackingViewMetricIds,
    saveOperationalRecord, deleteOperationalRecord } = useStore();
  const [date, setDate] = useState(businessDay);
  const [draft, setDraft] = useState<Record<string, "Yes" | "No">>({});
  const [adding, setAdding] = useState(false);
  const [managing, setManaging] = useState(false);
  const [editingItem, setEditingItem] = useState<StoreItem | null>(null);
  const [removingItem, setRemovingItem] = useState<StoreItem | null>(null);
  const [details, setDetails] = useState<Usage | null>(null);
  const [olderRecordsOpen, setOlderRecordsOpen] = useState(false);
  const [olderRecord, setOlderRecord] = useState<VersionedTrackingEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const clock = useEntryWindow();
  const lookup = useStoreChecklistItems(projectId);
  const canViewUsage = trackingViewMetricIds === null || trackingViewMetricIds.includes("stores");
  const canSave = !readOnly && (trackingMetricIds === null || trackingMetricIds.includes("stores"));
  const canManage = !readOnly && (role === "Super Admin" || trackingMetricIds?.includes("store-items"));
  const allUsage = useMemo(() => projectVersionedEntries(db).storeUsage.filter(row => row.projectId === projectId), [db, projectId]);
  const compatibleIds = new Set(allUsage.map(row => row.versionedEntryId).filter(Boolean));
  const olderRecords = db.defaultTrackingEntries.filter(row => row.projectId === projectId && row.metricId === "stores" && !compatibleIds.has(row.id))
    .toSorted((a, b) => b.date.localeCompare(a.date));
  const saved = useMemo(() => new Map(allUsage.filter(row => row.date === date).map(row => [row.storeItemId, row])), [allUsage, date]);
  const items = useMemo(() => applicableStoreItems(lookup.items, allUsage, projectId, date), [lookup.items, allUsage, projectId, date]);
  const changed = items.filter(item => storeUsageDraftChanged(saved.get(item.id), draft[item.id]));
  const dirty = changed.length > 0;
  const marked = items.filter(item => (draft[item.id] ?? saved.get(item.id)?.used) !== undefined).length;
  const saveable = canSave && dirty && changed.some(item => !entryTimeError(saved.get(item.id), date, clock.now));

  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const beforeSiteSwitch = (event: Event) => { if (!window.confirm(leaveMessage)) event.preventDefault(); };
    const captureLink = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest("a[href]") as HTMLAnchorElement | null;
      if (!link || link.pathname === window.location.pathname && link.search === window.location.search ||
        event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (!window.confirm(leaveMessage)) { event.preventDefault(); event.stopPropagation(); }
    };
    let restoring = false;
    const onBack = () => {
      if (restoring) { restoring = false; return; }
      if (!window.confirm(leaveMessage)) { restoring = true; window.history.forward(); }
    };
    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("constat:before-site-switch", beforeSiteSwitch);
    document.addEventListener("click", captureLink, true);
    window.addEventListener("popstate", onBack);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      window.removeEventListener("constat:before-site-switch", beforeSiteSwitch);
      document.removeEventListener("click", captureLink, true);
      window.removeEventListener("popstate", onBack);
    };
  }, [dirty]);

  function changeDate(next: string) {
    if (!next || next === date) return;
    if (dirty && !window.confirm(leaveMessage)) return;
    setDate(next); setDraft({}); setError("");
  }
  function mark(itemId: string, choice: "Yes" | "No") {
    const previous = saved.get(itemId)?.used;
    setDraft(current => {
      const selected = current[itemId] ?? previous;
      const next = selected === choice ? previous : choice;
      const copy = { ...current };
      if (next === undefined || next === previous) delete copy[itemId];
      else copy[itemId] = next;
      return copy;
    });
  }
  async function save() {
    if (!saveable || busy) return;
    setBusy(true); setError("");
    try {
      for (const item of changed) {
        const status = draft[item.id];
        const prior = saved.get(item.id);
        const problem = entryTimeError(prior, date, clock.now);
        if (problem) throw new Error(`${item.name}: ${problem}`);
        const stamp = new Date().toISOString();
        const source = prior?.versionedEntryId ? db.defaultTrackingEntries.find(row => row.id === prior.versionedEntryId) : undefined;
        if (source) {
          await saveOperationalRecord("defaultTrackingEntries", {
            ...source, values: { ...source.values, used: status,
              ...(status === "No" ? { quantity: "" } : {}) }, updatedAt: stamp,
          });
        } else {
          const row: Usage = prior ? { ...prior, used: status,
            ...(status === "No" ? { quantity: null } : {}), updatedAt: stamp } : {
              id: newId(), projectId, storeItemId: item.id, date, used: status,
              quantity: null, team: "", workArea: "", notes: "", createdAt: stamp, updatedAt: stamp,
            };
          await saveOperationalRecord("storeUsage", row);
        }
        setDraft(current => { const next = { ...current }; delete next[item.id]; return next; });
      }
      toast.success("Store usage saved.");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not save store usage.";
      setError(message); toast.error(message);
    } finally { setBusy(false); }
  }

  return <div className="stores-checklist-page">
    <PageHeading title="Stores" description="Record whether each store item was used."
      action={canManage ? <div className="stores-heading-actions"><Button onClick={() => setAdding(true)}><Plus size={16} />Add item</Button>
        <Button variant="secondary" onClick={() => setManaging(true)}>Manage items</Button></div> : undefined} />
    <div className="stores-checklist-toolbar"><label className="stores-date-label">Date
      <input aria-label="Store usage date" type="date" value={date} onChange={event => changeDate(event.target.value)} />
    </label><span>{displayDate(date)}</span></div>
    {!canViewUsage ? <Empty title="Store usage unavailable" description="Ask your site administrator for access to daily store usage." /> :
      lookup.loading ? <p role="status">Loading store items…</p> : lookup.error ?
        <div className="info-note" role="alert"><p>Store items could not be loaded: {lookup.error}</p>
          <Button variant="secondary" onClick={lookup.retry}>Retry</Button></div> : <>
        {!items.length ? <Empty title="No store items for this date" description="Items added later do not count as unmarked on earlier days."
          action={canManage && date === businessDay() ? <Button onClick={() => setAdding(true)}>Add item</Button> : undefined} /> :
          <div className="stores-checklist-table"><table><thead><tr><th scope="col">Item</th><th scope="col">Usage</th></tr></thead>
            <tbody>{items.map(item => {
              const row = saved.get(item.id);
              const status = draft[item.id] ?? row?.used;
              const locked = !canSave || !!entryTimeError(row, date, clock.now);
              const legacyDetails = row && (row.quantity !== null || row.team || row.workArea || row.notes || row.versionedEntryId);
              return <tr key={item.id}><th scope="row"><span>{item.name}</span>
                {legacyDetails && <button type="button" className="stores-detail-link" onClick={() => setDetails(row)}>View saved details</button>}
              </th><td><div className="stores-usage-choices" role="group" aria-label={`Usage for ${item.name}`}>
                <button type="button" aria-pressed={status === "Yes"} disabled={locked || busy}
                  className={status === "Yes" ? "is-selected" : ""} onClick={() => mark(item.id, "Yes")}>Used</button>
                <button type="button" aria-pressed={status === "No"} disabled={locked || busy}
                  className={status === "No" ? "is-selected" : ""} onClick={() => mark(item.id, "No")}>Not used</button>
              </div></td></tr>;
            })}</tbody></table></div>}
        <div className="stores-checklist-footer"><span role="status">{marked} of {items.length} marked{dirty ? " · Unsaved changes" : ""}</span>
          {canSave && <Button disabled={!saveable || busy} onClick={() => void save()}>{busy ? "Saving…" : "Save usage"}</Button>}</div>
        {olderRecords.length > 0 && <button type="button" className="stores-detail-link" onClick={() => setOlderRecordsOpen(true)}>Earlier configured store records</button>}
        {error && <p role="alert" className="form-error">{error}</p>}
      </>}
    {olderRecordsOpen && <Modal open title="Earlier configured store records" description="Saved records keep their original fields and values." onClose={() => setOlderRecordsOpen(false)}>
      <Table rows={olderRecords} empty="No earlier records." columns={[{ title: "Date", render: row => displayDate(row.date) },
        { title: "Record", render: row => row.values.storeItemId ? lookup.items.find(item => item.id === row.values.storeItemId)?.name ?? "Store item" : "Store record" },
        { title: "Actions", render: row => <Button variant="secondary" onClick={() => setOlderRecord(row)}>View</Button> }]} />
    </Modal>}
    {olderRecord && <Modal open title={`Store record · ${displayDate(olderRecord.date)}`} onClose={() => setOlderRecord(null)}>
      <dl className="details">{olderRecord.definition.parameters.map(field => <div key={field.id}><dt>{field.name}</dt><dd>{olderRecord.values[field.id] || "—"}</dd></div>)}</dl>
      <div className="form-actions"><Button variant="secondary" onClick={() => setOlderRecord(null)}>Close</Button></div>
    </Modal>}
    {adding && <AddStoreItem projectId={projectId} onClose={() => { setAdding(false); lookup.retry(); }} />}
    {managing && <Modal open title="Manage store items" description="Existing inventory details remain available here." onClose={() => setManaging(false)}>
      <Table rows={db.storeItems.filter(item => item.projectId === projectId)} empty="No store items yet."
        columns={[{ title: "Item", render: item => item.name }, { title: "Status", render: item => item.status },
          { title: "Actions", render: item => <div className="stores-manage-actions"><Button variant="secondary" onClick={() => setEditingItem(item)}>Edit</Button>
            <Button variant="secondary" onClick={() => setRemovingItem(item)}>Remove</Button></div> }]} />
    </Modal>}
    {editingItem && <RecordForm collection="storeItems" record={editingItem} projectId={projectId} companyId={companyId}
      title={`Edit ${editingItem.name}`} onClose={() => { setEditingItem(null); lookup.retry(); }} />}
    <Confirm open={!!removingItem} title={`Remove ${removingItem?.name ?? "item"}?`}
      description="Items with saved usage cannot be permanently deleted. Existing records remain protected."
      onClose={() => setRemovingItem(null)} onConfirm={() => { if (!removingItem) return;
        void deleteOperationalRecord("storeItems", removingItem.id).then(() => {
          setRemovingItem(null); lookup.retry(); toast.success("Item removed.");
        }).catch(cause => toast.error(cause instanceof Error ? cause.message : "Could not remove item."));
      }} />
    {details && <Modal open title={`${lookup.items.find(item => item.id === details.storeItemId)?.name ?? "Store item"} · ${displayDate(details.date)}`}
      description="Saved usage details." onClose={() => setDetails(null)}><dl className="details">
        <div><dt>Usage</dt><dd>{details.used === "Yes" ? "Used" : "Not used"}</dd></div>
        {details.quantity !== null && <div><dt>Quantity used</dt><dd>{details.quantity}</dd></div>}
        {details.team && <div><dt>Team</dt><dd>{details.team}</dd></div>}
        {details.workArea && <div><dt>Area</dt><dd>{details.workArea}</dd></div>}
        {details.notes && <div><dt>Notes</dt><dd>{details.notes}</dd></div>}
        {details.versionedEntryId && db.defaultTrackingEntries.find(row => row.id === details.versionedEntryId)?.definition.parameters
          .filter(field => !["date", "storeItemId", "used", "quantity", "team", "workArea", "notes"].includes(field.id))
          .map(field => <div key={field.id}><dt>{field.name}</dt><dd>{db.defaultTrackingEntries.find(row => row.id === details.versionedEntryId)?.values[field.id] || "—"}</dd></div>)}
      </dl></Modal>}
  </div>;
}

function AddStoreItem({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const { db, saveOperationalRecord } = useStore();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: React.FormEvent) {
    event.preventDefault(); if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) { setError("Enter an item name."); return; }
    if (db.storeItems.some(item => item.projectId === projectId && item.name.toLocaleLowerCase() === trimmed.toLocaleLowerCase())) {
      setError("An item with this name already exists on this site."); return;
    }
    const stamp = new Date().toISOString();
    setBusy(true); setError("");
    try {
      await saveOperationalRecord("storeItems", { id: newId(), projectId, name: trimmed,
        category: "", specification: "", totalQuantity: 0, unit: "Nos", status: "Active", notes: "",
        createdAt: stamp, updatedAt: stamp });
      toast.success("Store item added."); onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not add the item."); }
    finally { setBusy(false); }
  }
  return <Modal open title="Add item" description="Add an item to this site's store checklist." onClose={onClose}>
    <form className="record-form" onSubmit={submit}><Field label="Item name" required error={error}>
      <input required maxLength={200} value={name} onChange={event => setName(event.target.value)} autoFocus />
    </Field><div className="form-actions"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
      <Button type="submit" disabled={busy}>{busy ? "Adding…" : "Add item"}</Button></div></form>
  </Modal>;
}
