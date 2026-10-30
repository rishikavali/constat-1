"use client";
import { SmartSelect } from "./smart-select";
import { useState } from "react";
import {
  defaultMetricOverrideSchema,
  workspaceTrackingGroups,
  type DefaultMetricOverride,
  type TrackingWorkspace,
} from "@/lib/tracking-workspace";
import {
  defaultMetricConfiguration,
  type DefaultMetricId,
} from "@/lib/default-tracking";
import { trackingConsequences } from "@/lib/versioned-tracking";
import { useStore } from "./store";
import { Button, Field, Modal, ModalDismiss } from "./ui";
import { MetricParametersEditor } from "./tracking-parameters";

export function DefaultMetricEditor({
  id,
  projectId,
  settings,
  onClose,
  onSave,
}: {
  id: DefaultMetricId;
  projectId: string;
  settings: TrackingWorkspace;
  onClose: () => void;
  onSave: (config: DefaultMetricOverride) => Promise<void>;
}) {
  const { db } = useStore();
  const [config, setConfig] = useState(() =>
    defaultMetricConfiguration(db, projectId, id),
  );
  const [parameters, setParameters] = useState(config.parameters);
  const [saving, setSaving] = useState(false),
    [error, setError] = useState("");
  const consequences = trackingConsequences({ ...config, parameters });
  const [accepted, setAccepted] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError("");
    setSaving(true);
    try {
      await onSave(
        defaultMetricOverrideSchema.parse({ ...config, parameters }),
      );
      onClose();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not configure this metric.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title="Configure tracking metric"
      description="Edit this site’s starting template. Record identities and site ownership stay separate from tracking fields."
    >
      <form className="metric-configuration-form" onSubmit={submit}>
        <fieldset disabled={saving} className="metric-form-fields">
          <div className="form-grid">
            <Field label="Metric name" required>
              <input
                required
                maxLength={200}
                value={config.name}
                onChange={(e) => setConfig({ ...config, name: e.target.value })}
              />
            </Field>
            <Field label="Sidebar group" required>
              <SmartSelect
                value={config.group}
                onChange={(e) =>
                  setConfig({ ...config, group: e.target.value })
                }
              >
                {workspaceTrackingGroups(settings)
                  .filter((g) => !g.deleted)
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                      {g.hidden ? " (hidden)" : ""}
                    </option>
                  ))}
              </SmartSelect>
            </Field>
          </div>
          <Field label="Description">
            <textarea
              rows={2}
              maxLength={2000}
              value={config.description}
              onChange={(e) =>
                setConfig({ ...config, description: e.target.value })
              }
            />
          </Field>
          <MetricParametersEditor
            parameters={parameters}
            setParameters={setParameters}
            maxParameters={50}
            reorderable
            guidance="Up to 50 fields in total. The original workflow supports 20 additional fields; templates with more additional fields use the configurable entry form. All fields are editable. Structural changes create a new version for future entries. Earlier entries retain their field names, types, units and values. Units are never converted automatically."
          />
        </fieldset>
        {consequences.length > 0 && (
          <div className="info-note">
            <h3>Effect on this configuration</h3>
            <ul>
              {consequences.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
            <label className="tracking-checkbox">
              <input
                type="checkbox"
                checked={accepted}
                onChange={(e) => setAccepted(e.target.checked)}
              />{" "}
              I understand these changes apply to future entries.
            </label>
          </div>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <ModalDismiss><Button
            type="button"
            variant="secondary"
            disabled={saving}
          >
            Cancel
          </Button></ModalDismiss>
          <Button
            type="submit"
            disabled={saving || (consequences.length > 0 && !accepted)}
          >
            {saving ? "Saving…" : "Save metric"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
