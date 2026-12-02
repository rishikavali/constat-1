"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { customTrackingDefinitionSchema, metricParameters, type CustomTrackingDefinition } from "@/lib/custom-tracking";
import { newId } from "@/lib/id";
import { setMetricRemoved } from "@/lib/tracking-removal";
import { siteTrackingWorkspace } from "@/lib/tracking-workspace";
import { workEntryUnit, workItemRatesForSite, workItemUnit, WORK_QUANTITY, WORK_RATE_CHANGE_HINT, WORK_REMARKS, WORK_REMOVED } from "@/lib/work-sheet";
import { MetricForm } from "./custom-tracking";
import { SmartSelect } from "./smart-select";
import { useStore } from "./store";
import { Button, Field, focusInvalidField, Modal, ModalDismiss } from "./ui";

const standardUnits = ["m³", "m²", "metres", "tonnes", "numbers"];

export function WorkItemForm({ projectId, definition, requestedUnit, onClose, onRemoved }: {
  projectId: string; definition?: CustomTrackingDefinition; requestedUnit: string;
  onClose: () => void; onRemoved: () => void;
}) {
  const { db, saveTrackingMetric, setWorkItemRate, saveOperationalRecord } = useStore();
  const [original] = useState(definition);
  const [itemId] = useState(() => original?.id ?? newId());
  const [initialUnit] = useState(() => original ? workItemUnit(original) : "");
  const [historicalUnit] = useState(() => original && requestedUnit && requestedUnit !== initialUnit &&
    db.customTrackingEntries.some(row => row.projectId === projectId && row.definitionId === original.id && workEntryUnit(row) === requestedUnit)
    ? requestedUnit : "");
  const [revision] = useState(() => ({
    mode: original ? "edit" as const : "create" as const,
    metricUpdatedAt: original?.serverUpdatedAt ?? null,
    workspaceUpdatedAt: siteTrackingWorkspace(db, projectId).serverUpdatedAt ?? null,
  }));
  const [name, setName] = useState(original?.name ?? "");
  const [unitChoice, setUnitChoice] = useState(initialUnit && !standardUnits.includes(initialUnit) ? "custom" : initialUnit);
  const [customUnit, setCustomUnit] = useState(initialUnit && !standardUnits.includes(initialUnit) ? initialUnit : "");
  const [rateDrafts, setRateDrafts] = useState(() => new Map<string, string>());
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [removing, setRemoving] = useState(false);
  const submitting = useRef(false);

  const unit = (unitChoice === "custom" ? customUnit : unitChoice).trim();
  const rateUnit = historicalUnit || unit;
  const savedRate = workItemRatesForSite(db.workItemRateEvents, projectId)(itemId, rateUnit);
  const initialRateText = savedRate === undefined ? "" : String(savedRate);
  const rateText = rateDrafts.get(rateUnit) ?? initialRateText;
  const rate = rateText.trim() === "" ? undefined : Number(rateText);
  const rateChanged = rate !== undefined && rate !== savedRate;
  const configChanged = name.trim() !== (original?.name ?? "") || unit !== initialUnit;
  const changed = configChanged || rateText !== initialRateText;
  const rateError = rate !== undefined && (!Number.isFinite(rate) || rate < 0 || rate > 1e12);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    setError("");
    if (!name.trim() || !rateUnit || rateError) {
      setInvalid(true);
      focusInvalidField(event.currentTarget);
      return;
    }
    submitting.current = true;
    setBusy(true);
    try {
      if (!original || configChanged && !historicalUnit) {
        const stamp = new Date().toISOString();
        const parameters = original
          ? metricParameters(original).map(field => field.id === WORK_QUANTITY ? { ...field, unit } : field)
          : [
            { id: WORK_QUANTITY, name: "Quantity executed", dataType: "number", unit, required: true, showOnDashboard: false },
            { id: WORK_REMARKS, name: "Remarks", dataType: "text", unit: "", required: false, showOnDashboard: false },
            { id: WORK_REMOVED, name: "Removed", dataType: "yes_no", unit: "", required: false, showOnDashboard: false },
          ];
        const next = customTrackingDefinitionSchema.parse({
          description: "", status: "Active", dataType: "text", unit: "", showOnDashboard: false,
          createdAt: stamp, ...original, id: itemId, projectId, name, metricRole: "activity", parameters, updatedAt: stamp,
        });
        await saveTrackingMetric(next, "Daily Work", revision, rateChanged ? { unit, rate } : undefined);
      } else if (rateChanged) {
        await setWorkItemRate(projectId, itemId, rateUnit, rate);
      }
      if (!original || configChanged || rateChanged) toast.success(original ? "Work item updated." : "Work item added.");
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the work item.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function removeItem() {
    if (!definition || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const settings = siteTrackingWorkspace(db, projectId);
      const next = setMetricRemoved(settings, { id: `custom:${itemId}`, label: definition.name,
        group: "Daily Work", href: `/work-log?item=${encodeURIComponent(itemId)}`, hidden: false, definition }, true);
      await saveOperationalRecord("trackingWorkspaces", { ...next, updatedAt: new Date().toISOString() });
      toast.success(`${definition.name} moved to Removed items.`);
      onRemoved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove the work item.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <Modal open title={original ? "Edit work item" : "Add work item"} description={null} onClose={onClose}
    onBeforeClose={() => !submitting.current} hasUnsavedChanges={changed}>
    <form className="record-form" onSubmit={submit}>
      <fieldset disabled={busy} className="metric-form-fields">
        <Field label="Work item name" required={!historicalUnit} error={invalid && !name.trim() ? "Enter a work item name." : undefined}>
          <input required={!historicalUnit} readOnly={!!historicalUnit} aria-invalid={invalid && !name.trim()}
            maxLength={200} value={name} onChange={event => setName(event.target.value)} />
        </Field>
        {historicalUnit ? <Field label="Recorded unit"><input readOnly value={historicalUnit} /></Field> :
          <Field label="Unit" required>
            <SmartSelect required searchable={false} value={unitChoice} onChange={event => setUnitChoice(event.target.value)}>
              <option value="">Select unit</option>
              {standardUnits.map(value => <option key={value} value={value}>{value}</option>)}
              <option value="custom">Add custom unit…</option>
            </SmartSelect>
          </Field>}
        {!historicalUnit && unitChoice === "custom" && <Field label="Custom unit" required error={invalid && !unit ? "Enter a unit." : undefined}>
          <input required aria-invalid={invalid && !unit} maxLength={50} value={customUnit} onChange={event => setCustomUnit(event.target.value)} />
        </Field>}
        <Field label={rateUnit ? `Rate per ${rateUnit} (₹)` : "Rate (₹/unit)"}
          error={invalid && rateError ? "Enter a valid rate from ₹0 to ₹1 trillion." : undefined}>
          <input type="number" inputMode="decimal" min="0" max="1000000000000" step="any" value={rateText} disabled={!rateUnit}
            aria-invalid={invalid && rateError} placeholder="Optional"
            onChange={event => { const value = event.target.value; setRateDrafts(draft => new Map(draft).set(rateUnit, value)); }} />
        </Field>
      </fieldset>
      {original && rateChanged && !rateError && <p className="hint">{WORK_RATE_CHANGE_HINT}</p>}
      {savedRate !== undefined && rateText === "" && <p className="hint">Leave blank to keep the saved rate.</p>}
      {error && !removing && <p className="form-error" role="alert">{error}</p>}
      {original && !historicalUnit && <div className="work-item-secondary-actions">
        <button type="button" className="work-item-open" disabled={busy || changed}
          onClick={() => setAdvanced(true)}>Edit custom fields</button>
        <button type="button" className="work-item-open" disabled={busy}
          onClick={() => { setError(""); setRemoving(true); }}>Remove work item</button>
      </div>}
      <div className="form-actions">
        <ModalDismiss><Button type="button" variant="secondary" disabled={busy}>Cancel</Button></ModalDismiss>
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save work item"}</Button>
      </div>
    </form>
    {advanced && definition && <MetricForm projectId={projectId} definition={definition} initialGroup="Daily Work"
      onClose={() => setAdvanced(false)} onSaved={onClose} />}
    {removing && definition && <Modal open title={`Remove ${definition.name}?`}
      description="Remove this work item from active tracking. Its records and rates remain in Removed items and can be restored."
      onClose={() => { setError(""); setRemoving(false); }} onBeforeClose={() => !submitting.current}>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions">
        <ModalDismiss><Button type="button" variant="secondary" disabled={busy}>Cancel</Button></ModalDismiss>
        <Button type="button" variant="danger" disabled={busy} onClick={removeItem}>{busy ? "Removing…" : "Remove work item"}</Button>
      </div>
    </Modal>}
  </Modal>;
}
