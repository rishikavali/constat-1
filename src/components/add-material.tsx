"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { customTrackingDefinitionSchema } from "@/lib/custom-tracking";
import { newId } from "@/lib/id";
import { siteTrackingWorkspace } from "@/lib/tracking-workspace";
import { SmartSelect } from "./smart-select";
import { useStore } from "./store";
import { Button, Field, Modal, ModalDismiss } from "./ui";

export function AddMaterialButton({ projectId, variant = "primary" }: { projectId: string; variant?: "primary" | "secondary" }) {
  const { db, role, readOnly, saveTrackingMetric } = useStore();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [unitChoice, setUnitChoice] = useState("");
  const [customUnit, setCustomUnit] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [id, setId] = useState(newId);
  const canManage = role === "Super Admin" && !readOnly;
  if (!canManage) return null;
  const close = () => { if (!saving) setOpen(false); };
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError("");
    const materialName = name.trim();
    const unit = (unitChoice === "custom" ? customUnit : unitChoice).trim();
    if (!materialName) { setError("Enter a material name."); return; }
    if (!unit) { setError("Enter a unit."); return; }
    const stamp = new Date().toISOString();
    const parsed = customTrackingDefinitionSchema.safeParse({
      id, projectId, name: materialName, description: "", status: "Active",
      metricRole: "activity", dataType: "text", unit: "", showOnDashboard: false,
      parameters: [
        { id: "type", name: "Transaction type", dataType: "text", unit: "", required: true, showOnDashboard: false },
        { id: "quantity", name: "Quantity", dataType: "number", unit, required: true, showOnDashboard: false },
        { id: "supplier", name: "Supplier", dataType: "text", unit: "", required: false, showOnDashboard: false },
        { id: "reference", name: "Invoice / challan / reference", dataType: "text", unit: "", required: false, showOnDashboard: false },
        { id: "notes", name: "Notes", dataType: "text", unit: "", required: false, showOnDashboard: false },
      ], createdAt: stamp, updatedAt: stamp,
    });
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Check the material."); return; }
    setSaving(true);
    try {
      await saveTrackingMetric(parsed.data, "Materials", {
        mode: "create", metricUpdatedAt: null,
        workspaceUpdatedAt: siteTrackingWorkspace(db, projectId).serverUpdatedAt ?? null,
      });
      toast.success(`${materialName} added to Materials.`);
      setId(newId());
      setName("");
      setUnitChoice("");
      setCustomUnit("");
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not add the material.");
    } finally { setSaving(false); }
  }
  return <>
    <Button variant={variant} onClick={() => setOpen(true)}><Plus size={16} aria-hidden="true" />Add material</Button>
    {open && <Modal open title="Add material" onClose={close} className="compact-entry-modal">
      <form className="record-form" onSubmit={submit}>
        <fieldset className="metric-form-fields" disabled={saving}>
          <Field label="Material name" required><input autoFocus required maxLength={200} value={name} onChange={event => setName(event.target.value)} /></Field>
          <Field label="Unit" required><SmartSelect required searchable={false} value={unitChoice} onChange={event => setUnitChoice(event.target.value)}>
            <option value="">Select unit</option>
            {(["m³", "m²", "metres", "tonnes", "numbers", "bags", "kg", "L"] as const).map(unit => <option key={unit} value={unit}>{unit}</option>)}
            <option value="custom">Add custom unit…</option>
          </SmartSelect></Field>
          {unitChoice === "custom" && <Field label="Custom unit" required><input required maxLength={50} value={customUnit} onChange={event => setCustomUnit(event.target.value)} /></Field>}
        </fieldset>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="form-actions"><ModalDismiss><Button type="button" variant="secondary" disabled={saving}>Cancel</Button></ModalDismiss>
          <Button type="submit" disabled={saving}>{saving ? "Adding…" : "Add material"}</Button></div>
      </form>
    </Modal>}
  </>;
}
