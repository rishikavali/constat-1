"use client";

import { useState } from "react";
import { toast } from "sonner";
import { businessDay } from "@/lib/entry-edit-window";
import { customEntryDefinition, customMetricSnapshot, customTrackingEntrySchema, entryParameterValues, validateMetricEntry, type CustomTrackingDefinition, type CustomTrackingEntry } from "@/lib/custom-tracking";
import { customMaterialStock, materialEntryUnit, validateCustomMaterialStock } from "@/lib/custom-material";
import { displayDate, number } from "@/lib/format";
import { newId } from "@/lib/id";
import { canWrite } from "@/lib/permissions";
import { viewableRecordCount } from "@/lib/record-list-state";
import { CompactRecordActions } from "./compact-record-actions";
import { CompactRecordCard } from "./compact-record-card";
import { WorkspaceHeaderControls } from "./overview-header";
import { useEntryWindow, EntryWindowNotice } from "./entry-edit-window";
import { MaterialEntrySections } from "./material-entry-sections";
import { MaterialRecordDetails } from "./material-record-details";
import { MaterialStockPreview } from "./material-stock-preview";
import { recordedFieldLabel } from "@/lib/custom-record-presentation";
import { inlineDropdownValue, parseDropdownValue } from "@/lib/linked-metric";
import { openReportingPeriodSelector, useReportingPeriod } from "./reporting-period";
import { SmartSelect } from "./smart-select";
import { useStore } from "./store";
import { Badge, Button, Field, Modal, ModalDismiss, PageHeading, Table } from "./ui";

export function CustomMaterialRecordsPage({ definition }: { definition: CustomTrackingDefinition }) {
  const { db, role, readOnly, trackingMetricIds, trackingViewMetricIds } = useStore();
  const [editing, setEditing] = useState<CustomTrackingEntry | "new" | null>(null);
  const [view, setView] = useState<CustomTrackingEntry | null>(null);
  const { from, to, minimumDate } = useReportingPeriod();
  const key = `custom:${definition.id}`;
  const viewIds = trackingViewMetricIds ?? trackingMetricIds;
  const canView = viewIds === null || viewIds.includes(key);
  const writable = canView && !readOnly && definition.status === "Active" && canWrite(role, "customTrackingEntries") &&
    (trackingMetricIds === null || trackingMetricIds.includes(key));
  if (!canView) return <PageHeading title="Material unavailable" description="You do not have access to this material." />;
  const all = db.customTrackingEntries.filter(row => row.projectId === definition.projectId && row.definitionId === definition.id && !row.archivedAt);
  const entries = all.filter(row => (!from || row.date >= from) && (!to || row.date <= to))
    .toSorted((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const stock = customMaterialStock(all, definition);
  const actions = (row: CustomTrackingEntry) => <CompactRecordActions name={`${definition.name} ${displayDate(row.date)}`} record={row}
    onView={() => setView(row)} onEdit={writable ? () => setEditing(row) : undefined} />;
  return <>
    <PageHeading title={definition.name} description="Review receipts, consumption and current stock for this site."
      action={<WorkspaceHeaderControls action={writable ? <Button onClick={() => setEditing("new")}>Add entry</Button> : undefined} />} />
    {stock.length > 0 && <div className="panel compact-versioned-stock"><h2>Stock by recorded unit</h2>
      <p className="hint">All dates. Units remain separate; no conversion is applied.</p>
      {stock.map(row => <p key={row.unit}><strong>{number(row.available, 6)} {row.unit}</strong> available · {number(row.received, 6)} received · {number(row.consumed, 6)} consumed</p>)}
    </div>}
    <h2 className="compact-versioned-heading">Recorded entries</h2>
    <Table key={`${definition.id}:${from}:${to}`} className="tracking-record-table material-record-table" rows={entries}
      recordList={{ totalCount: viewableRecordCount(all, minimumDate), periodCount: entries.length, onClear: () => {}, onChangePeriod: openReportingPeriodSelector }}
      action={writable ? <Button onClick={() => setEditing("new")}>Add entry</Button> : undefined}
      columns={[
        { title: "Date", render: (row) => displayDate(row.date) },
        { title: "Type", render: (row) => <Badge className="material-type-badge">{entryParameterValues(row).type}</Badge> },
        { title: "Quantity", className: "numeric-column", render: (row) => number(Number(entryParameterValues(row).quantity), 6) },
        { title: "Unit", render: (row) => materialEntryUnit(row, definition) },
        { title: "Actions", render: actions },
      ]}
      mobileCard={row => <CompactRecordCard title={definition.name} date={displayDate(row.date)}
        fields={[{ label: "Type", value: <Badge className="material-type-badge">{entryParameterValues(row).type}</Badge> },
          { label: "Quantity", value: number(Number(entryParameterValues(row).quantity), 6) },
          { label: "Unit", value: materialEntryUnit(row, definition) }]}
        actions={actions(row)} />}
    />
    {editing && <CustomMaterialEntryForm key={editing === "new" ? "new" : editing.id} definition={definition}
      entry={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
    {view && <Modal open title={`${view.definition?.name ?? definition.name} entry`} description="Saved material details."
      className="material-detail-modal" onClose={() => setView(null)}>
      <MaterialRecordDetails date={view.date} type={entryParameterValues(view).type ?? ""}
        quantity={entryParameterValues(view).quantity ?? ""} unit={materialEntryUnit(view, definition)}
        supplier={entryParameterValues(view).supplier} reference={entryParameterValues(view).reference}
        notes={entryParameterValues(view).notes}
        additional={(view.definition?.parameters ?? definition.parameters ?? [])
          .filter(field => !["type", "quantity", "supplier", "reference", "notes"].includes(field.id) && entryParameterValues(view)[field.id]?.trim())
          .map(field => ({ label: recordedFieldLabel(field), value: entryParameterValues(view)[field.id] }))}
        createdAt={view.createdAt} updatedAt={view.updatedAt} />
      <div className="form-actions"><ModalDismiss><Button type="button" variant="secondary">Close</Button></ModalDismiss></div>
    </Modal>}
  </>;
}

function CustomMaterialEntryForm({ definition, entry, onClose }: {
  definition: CustomTrackingDefinition; entry?: CustomTrackingEntry; onClose: () => void;
}) {
  const { db, saveOperationalRecord } = useStore();
  const window = useEntryWindow(entry);
  const [snapshot] = useState(() => entry ? customEntryDefinition(entry, definition) : customMetricSnapshot(definition));
  const [recordId] = useState(() => entry?.id ?? newId());
  const [date, setDate] = useState(entry?.date ?? businessDay());
  const [values, setValues] = useState<Record<string, string>>(() => entry ? entryParameterValues(entry) : { type: "Received", quantity: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const unit = snapshot.parameters?.find(field => field.id === "quantity")?.unit ?? "";
  const available = customMaterialStock(db.customTrackingEntries, definition).find(row => row.unit === unit)?.available ?? 0;
  const oldValues = entry ? entryParameterValues(entry) : undefined;
  const oldContribution = entry && materialEntryUnit(entry, definition) === unit && oldValues?.quantity?.trim()
    ? (oldValues.type === "Received" ? 1 : -1) * Number(oldValues.quantity) : 0;
  const update = (key: string, value: string) => setValues(current => ({ ...current, [key]: value }));
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError("");
    try {
      window.check(date);
      const stamp = new Date().toISOString();
      const parsed = customTrackingEntrySchema.parse({ id: recordId, projectId: definition.projectId, definitionId: definition.id,
        definition: snapshot, date, value: "", values, archivedAt: entry?.archivedAt ?? null,
        createdAt: entry?.createdAt ?? stamp, updatedAt: stamp });
      validateMetricEntry(snapshot, parsed);
      validateCustomMaterialStock(db, definition, parsed);
      setSaving(true);
      await saveOperationalRecord("customTrackingEntries", parsed);
      toast.success("Material entry saved.");
      onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save the entry."); }
    finally { setSaving(false); }
  }
  const fields = [
    { id: "date", node: <Field label="Date" required><input type="date" required {...window.dateProps} value={date} onChange={event => setDate(event.target.value)} /></Field> },
    { id: "type", node: <Field label="Transaction type" required><SmartSelect value={values.type ?? "Received"} onChange={event => update("type", event.target.value)}><option value="Received">Received</option><option value="Consumed">Consumed</option></SmartSelect></Field> },
    { id: "quantity", node: <Field label={`Quantity${unit ? ` (${unit})` : ""}`} required><input type="number" inputMode="decimal" min="0.000001" step="any" required placeholder="Enter quantity" value={values.quantity ?? ""} onChange={event => update("quantity", event.target.value)} />
      <MaterialStockPreview available={available} draft={values.type === "Consumed" ? values.quantity : undefined} savedContribution={oldContribution} unit={unit} maximum={1e12} /></Field> },
    { id: "supplier", node: <Field label="Supplier (optional)"><input maxLength={2000} value={values.supplier ?? ""} onChange={event => update("supplier", event.target.value)} /></Field> },
    { id: "reference", node: <Field label="Invoice / challan / reference (optional)"><input maxLength={2000} value={values.reference ?? ""} onChange={event => update("reference", event.target.value)} /></Field> },
    { id: "notes", node: <Field label="Notes (optional)"><textarea rows={2} maxLength={2000} value={values.notes ?? ""} onChange={event => update("notes", event.target.value)} /></Field> },
    ...(snapshot.parameters ?? []).filter(field => !["type", "quantity", "supplier", "reference", "notes"].includes(field.id))
      .map(field => ({ id: field.id, node: <Field label={recordedFieldLabel(field)} required={field.required}>
        {field.dataType === "text" ? <textarea rows={2} required={field.required} maxLength={2000} value={values[field.id] ?? ""} onChange={event => update(field.id, event.target.value)} />
          : field.dataType === "yes_no" ? <SmartSelect required={field.required} value={values[field.id] ?? ""} onChange={event => update(field.id, event.target.value)}>
            <option value="">Not selected</option><option value="Yes">Yes</option><option value="No">No</option></SmartSelect>
          : field.dataType === "dropdown" && field.choices ? <SmartSelect required={field.required} value={values[field.id] ?? ""} onChange={event => update(field.id, event.target.value)}>
            <option value="">Choose an item</option>{field.choices.map(choice => {
              const selected = parseDropdownValue(values[field.id] ?? "");
              return <option key={choice.id} value={selected?.kind === "choice" && selected.choiceId === choice.id
                ? values[field.id] : inlineDropdownValue(choice)}>{choice.label}</option>;
            })}
          </SmartSelect>
          : <input type={field.dataType === "number" ? "number" : "date"} step={field.dataType === "number" ? "any" : undefined}
            required={field.required} value={values[field.id] ?? ""} onChange={event => update(field.id, event.target.value)} />}
      </Field> })),
  ];
  return <Modal open title={`${entry ? "Edit" : "Add"} ${snapshot.name}`} onClose={onClose} className="compact-entry-modal material-entry-modal">
    <form className={`record-form compact-entry-form compact-entry-form--material${values.type === "Consumed" ? " compact-entry-form--consumed" : ""}`} onSubmit={submit}>
      <EntryWindowNotice record={entry} date={date} />
      <fieldset className="metric-form-fields form-fields compact-entry-fields" disabled={saving || window.locked}>
        <MaterialEntrySections fields={fields} type={values.type ?? "Received"} />
      </fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions"><ModalDismiss><Button type="button" variant="secondary" disabled={saving}>Cancel</Button></ModalDismiss>
        <Button type="submit" disabled={saving || window.locked || window.isDateLocked(date)}>{saving ? "Saving…" : "Save record"}</Button></div>
    </form>
  </Modal>;
}
