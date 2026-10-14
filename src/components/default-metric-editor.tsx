"use client";
import { useState } from "react";
import {
  defaultMetricOverrideSchema,
  workspaceTrackingGroups,
  type DefaultMetricOverride,
  type TrackingWorkspace,
} from "@/lib/tracking-workspace";
import {
  coreParameters,
  defaultMetricConfiguration,
  lockedDefaultReason,
  recordedDefaultParameter,
  type DefaultMetricId,
} from "@/lib/default-tracking";
import { useStore } from "./store";
import { Button, Field, Modal } from "./ui";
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
  const core = coreParameters(id),
    coreIds = new Set(core.map((p) => p.id));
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
      description="Configure this site's display and additional fields. The existing route and records stay connected."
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
              <select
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
              </select>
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
            defaultFields
            maxParameters={core.length + 20}
            fixedSettings={(p) => coreIds.has(p.id)}
            lockedReason={(p) =>
              coreIds.has(p.id)
                ? lockedDefaultReason(id, p.id)
                : recordedDefaultParameter(db, projectId, id, p.id)
                  ? "Recorded parameters keep their type and unit so historical values remain readable."
                  : undefined
            }
            guidance="Existing field names can change; their types, units and validation stay fixed. Existing calculations provide core totals. Additional number fields can show dashboard totals. Required additional fields apply only to new entries; historical records can remain blank. Machinery and employee totals use the date the record was added."
          />
        </fieldset>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <Button
            type="button"
            variant="secondary"
            disabled={saving}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save metric"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
