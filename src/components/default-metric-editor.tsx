"use client";
import { SmartSelect } from "./smart-select";
import { useEffect, useRef, useState } from "react";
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
import { trackingMetricRole } from "@/lib/tracking-group-navigation";
import { useStore } from "./store";
import { Button, Field, Modal, ModalDismiss } from "./ui";
import { invalidTrackingField, MetricParametersEditor } from "./tracking-parameters";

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
  const [initialConfig] = useState(config);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [expandedField, setExpandedField] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<{ id: string; key?: string; nonce: number }>();
  const invalidSerial = useRef(0);
  const nameRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false),
    [error, setError] = useState("");
  const changed = JSON.stringify({ ...config, parameters }) !== JSON.stringify(initialConfig);
  const consequences = JSON.stringify(parameters) === JSON.stringify(initialConfig.parameters)
    ? [] : trackingConsequences({ ...config, parameters });
  const needsAcceptance = consequences.some(message => /disabled|require|incompatible/i.test(message));
  const consequenceText = consequences.join("\n");
  const noticeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!consequenceText) return;
    const frame = requestAnimationFrame(() => noticeRef.current?.scrollIntoView({ block: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [consequenceText]);
  const [accepted, setAccepted] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving || !changed) return;
    setError("");
    const parsed = defaultMetricOverrideSchema.safeParse({ ...config, parameters });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = invalidTrackingField(parsed.error.issues, parameters, ++invalidSerial.current);
      setInvalidField(field);
      if (field) setExpandedField(field.id);
      else {
        setDetailsOpen(true);
        requestAnimationFrame(() => nameRef.current?.focus());
      }
      setError(issue?.message ?? "Check the form fields.");
      return;
    }
    setSaving(true);
    try {
      await onSave(parsed.data);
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
      title={config.name}
      description={`${workspaceTrackingGroups(settings).find(group => group.id === config.group)?.name ?? config.group} · ${trackingMetricRole(db, projectId, id) === "register" ? "List" : "Activity"}`}
    >
      <form className="metric-configuration-form" onSubmit={submit} noValidate>
        <div className="metric-configuration-scroll">
        <fieldset disabled={saving} className="metric-form-fields">
          <details className="tracker-details" open={detailsOpen} onToggle={event => setDetailsOpen(event.currentTarget.open)}>
            <summary>Tracker details</summary>
            <div className="tracker-details-content"><div className="form-grid">
            <Field label="Metric name" required>
              <input
                ref={nameRef}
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
          </div></details>
          <MetricParametersEditor
            parameters={parameters}
            setParameters={setParameters}
            maxParameters={50}
            reorderable
            invalidField={invalidField}
            expandedId={expandedField}
            setExpandedId={setExpandedField}
          />
        </fieldset>
        {consequences.length > 0 && (
          <div ref={noticeRef} className="info-note">
            <ul>
              {consequences.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
            {needsAcceptance && <label className="tracking-checkbox">
              <input
                type="checkbox"
                checked={accepted}
                onChange={(e) => setAccepted(e.target.checked)}
              />{" "}
              I understand these changes apply to future entries.
            </label>}
          </div>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        </div>
        <div className="form-actions">
          <p className="metric-form-future-note">Changes apply to future entries.</p>
          <ModalDismiss><Button
            type="button"
            variant="secondary"
            disabled={saving}
          >
            Cancel
          </Button></ModalDismiss>
          <Button
            type="submit"
            disabled={saving || !changed || (needsAcceptance && !accepted)}
          >
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
