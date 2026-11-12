"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { customTrackingDefinitionSchema } from "@/lib/custom-tracking";
import { newId } from "@/lib/id";
import { siteTrackingWorkspace, type TrackingGroup } from "@/lib/tracking-workspace";
import { useStore } from "./store";
import { SmartSelect } from "./smart-select";
import { Button, Field, Modal } from "./ui";

export function QuickTrackerForm({ projectId, group, groupName, groups, onClose, inline = false }: {
  projectId: string;
  group?: TrackingGroup;
  groupName?: string;
  groups?: { id: TrackingGroup; name: string }[];
  onClose: () => void;
  inline?: boolean;
}) {
  const { db, saveTrackingMetric } = useStore();
  const [id] = useState(newId);
  const [fieldId] = useState(newId);
  const [workspaceUpdatedAt] = useState(siteTrackingWorkspace(db, projectId).serverUpdatedAt ?? null);
  const [name, setName] = useState("");
  const [role, setRole] = useState<"register" | "activity">("activity");
  const [selectedGroup, setSelectedGroup] = useState<TrackingGroup>(group ?? groups?.[0]?.id ?? "Machinery");
  const selectedGroupName = groups?.find(item => item.id === selectedGroup)?.name ?? groupName ?? "this group";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    const stamp = new Date().toISOString();
    const parsed = customTrackingDefinitionSchema.safeParse({
      id, projectId, name: name.trim(), description: "", status: "Active", metricRole: role,
      dataType: "text", unit: "", showOnDashboard: false,
      parameters: [{ id: fieldId, name: role === "register" ? "Name" : "Details",
        dataType: "text", unit: "", required: true, showOnDashboard: false }],
      createdAt: stamp, updatedAt: stamp,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the tracker name.");
      return;
    }
    setBusy(true);
    try {
      await saveTrackingMetric(parsed.data, selectedGroup, { mode: "create", metricUpdatedAt: null, workspaceUpdatedAt });
      toast.success(`${name.trim()} added to ${selectedGroupName}.`);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not add the tracker.");
    } finally {
      setBusy(false);
    }
  }

  const form = <form onSubmit={submit} className="record-form">
    <fieldset disabled={busy} className="metric-form-fields">
      <Field label="Tracker name" required><input required maxLength={200} value={name}
        onChange={event => setName(event.target.value)} placeholder="e.g. Concrete Pour Log" /></Field>
      {!group && <Field label="Tracking group" required><SmartSelect value={selectedGroup}
        onChange={event => setSelectedGroup(event.target.value as TrackingGroup)}>
        {groups?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </SmartSelect></Field>}
      <Field label="What do you want to track?" required>
        <SmartSelect value={role} onChange={event => setRole(event.target.value as typeof role)}>
          <option value="activity">Record activity by date</option>
          <option value="register">Keep a list</option>
        </SmartSelect>
      </Field>
      <p className="hint">{role === "register"
        ? "Keep a list of things, such as machines or bridge piers."
        : "Record dated work, such as concrete pours or site inspections."}</p>
      <p className="hint">A starter form is ready. Use Edit form later to add or change fields.</p>
    </fieldset>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="form-actions"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
      <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Add tracker"}</Button></div>
  </form>;
  return inline ? <section className="tracking-setup-form" aria-label="Add custom tracker">
    <div className="tracking-setup-form-heading"><div><small>{selectedGroupName}</small><h2>Add custom tracker</h2></div>
      <button type="button" aria-label="Close Add custom tracker" onClick={onClose}><X size={19} /></button></div>{form}
  </section> : <Modal open title="Add custom tracker" description={group ? `Add a tracker to ${selectedGroupName}.` : "Choose a group for this site's new tracker."} onClose={onClose}>{form}</Modal>;
}
