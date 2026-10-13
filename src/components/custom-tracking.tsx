"use client";

import Link from "next/link";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  customTrackingDataTypes,
  customTrackingDefinitionSchema,
  customTrackingEntrySchema,
  customTrackingTypeLabels,
  entryParameterValues,
  metricParameters,
  validateMetricEntry,
  type CustomTrackingDefinition,
  type CustomTrackingEntry,
  type TrackingParameter,
} from "@/lib/custom-tracking";
import {
  siteTrackingWorkspace,
  workspaceTrackingGroups,
  type TrackingGroup,
} from "@/lib/tracking-workspace";
import { displayDate, number, today } from "@/lib/format";
import { newId } from "@/lib/id";
import { useStore } from "./store";
import { Badge, Button, Field, Modal, PageHeading, Table } from "./ui";
import { TrackingWorkspaceSettings } from "./tracking-workspace";

const newParameter = (): TrackingParameter => ({
  id: newId(),
  name: "",
  dataType: "number",
  unit: "",
  required: true,
  showOnDashboard: false,
});
function MetricForm({
  projectId,
  definition,
  initialGroup,
  onClose,
}: {
  projectId: string;
  definition?: CustomTrackingDefinition;
  initialGroup: TrackingGroup;
  onClose: () => void;
}) {
  const { db, saveTrackingMetric } = useStore();
  const [metricId] = useState(() => definition?.id ?? newId());
  const [name, setName] = useState(definition?.name ?? "");
  const [description, setDescription] = useState(definition?.description ?? "");
  const [group, setGroup] = useState<TrackingGroup>(
    siteTrackingWorkspace(db, projectId).customItems.find(
      (row) => row.definitionId === definition?.id,
    )?.group ?? initialGroup,
  );
  const [status, setStatus] = useState(definition?.status ?? "Active");
  const [parameters, setParameters] = useState<TrackingParameter[]>(() =>
    definition ? metricParameters(definition) : [newParameter()],
  );
  const hasHistory =
    !!definition &&
    (definition.hasRecordedHistory ||
      db.customTrackingEntries.some(
        (row) =>
          row.projectId === projectId && row.definitionId === definition.id,
      ));
  const originalIds = new Set(
    definition ? metricParameters(definition).map((p) => p.id) : [],
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const update = (id: string, changes: Partial<TrackingParameter>) =>
    setParameters((rows) =>
      rows.map((row) => (row.id === id ? { ...row, ...changes } : row)),
    );
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError("");
    const stamp = new Date().toISOString();
    const parsed = customTrackingDefinitionSchema.safeParse({
      id: metricId,
      projectId,
      name,
      description,
      parameters,
      status,
      dataType: definition?.dataType ?? "text",
      unit: definition?.unit ?? "",
      showOnDashboard:
        status === "Active" && (definition?.showOnDashboard ?? false),
      createdAt: definition?.createdAt ?? stamp,
      updatedAt: stamp,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the metric details.");
      return;
    }
    setSaving(true);
    try {
      await saveTrackingMetric(parsed.data, group);
      toast.success(
        definition
          ? "Tracking metric configured."
          : "Tracking metric added to this site's sidebar.",
      );
      onClose();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save the metric.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={definition ? "Configure tracking metric" : "Add metric"}
      description={`Define the parameters for ${workspaceTrackingGroups(siteTrackingWorkspace(db, projectId)).find((item) => item.id === group)?.name ?? "this group"}.`}
    >
      <form className="metric-configuration-form" onSubmit={submit}>
        <fieldset disabled={saving} className="metric-form-fields">
          <div className="form-grid">
            <Field label="Metric name" required>
              <input
                required
                maxLength={200}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Drilling"
              />
            </Field>
            {definition && (
              <Field label="Sidebar group" required>
                <select
                  value={group}
                  onChange={(e) => setGroup(e.target.value as TrackingGroup)}
                >
                  {workspaceTrackingGroups(
                    siteTrackingWorkspace(db, projectId),
                  ).filter((item) => !item.deleted).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                      {item.hidden ? " (hidden)" : ""}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </div>
          <Field label="Description">
            <textarea
              rows={2}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional guidance for the site team"
            />
          </Field>
          <div className="metric-parameters-heading">
            <h3>Parameters</h3>
            <span>{parameters.length} / 20</span>
          </div>
          {hasHistory && (
            <p className="tracking-guidance">
              Recorded parameters keep their type and unit so existing records
              stay readable. You can rename them, change their settings, or add
              parameters.
            </p>
          )}
          {parameters.map((parameter, index) => {
            const locked = hasHistory && originalIds.has(parameter.id);
            return (
              <fieldset className="metric-parameter" key={parameter.id}>
                <legend>Parameter {index + 1}</legend>
                <div className="form-grid">
                  <Field label="Parameter name" required>
                    <input
                      required
                      maxLength={200}
                      value={parameter.name}
                      onChange={(e) =>
                        update(parameter.id, { name: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="Type" required>
                    <select
                      disabled={locked}
                      value={parameter.dataType}
                      onChange={(e) =>
                        update(parameter.id, {
                          dataType: e.target
                            .value as TrackingParameter["dataType"],
                          unit: "",
                          showOnDashboard: false,
                        })
                      }
                    >
                      {customTrackingDataTypes.map((type) => (
                        <option value={type} key={type}>
                          {customTrackingTypeLabels[type]}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {parameter.dataType === "number" && (
                    <Field label="Unit">
                      <input
                        disabled={locked}
                        maxLength={50}
                        value={parameter.unit}
                        placeholder="e.g. kg, holes, hours"
                        onChange={(e) =>
                          update(parameter.id, { unit: e.target.value })
                        }
                      />
                    </Field>
                  )}
                </div>
                <div className="metric-parameter-options">
                  <label className="tracking-checkbox">
                    <input
                      type="checkbox"
                      checked={parameter.required}
                      onChange={(e) =>
                        update(parameter.id, { required: e.target.checked })
                      }
                    />{" "}
                    Required
                  </label>
                  {parameter.dataType === "number" && (
                    <label className="tracking-checkbox">
                      <input
                        type="checkbox"
                        checked={parameter.showOnDashboard}
                        onChange={(e) =>
                          update(parameter.id, {
                            showOnDashboard: e.target.checked,
                          })
                        }
                      />{" "}
                      Show total on dashboard
                    </label>
                  )}
                  <button
                    type="button"
                    className="tracking-remove"
                    disabled={locked || parameters.length === 1}
                    aria-label={`Remove parameter ${index + 1}`}
                    onClick={() =>
                      setParameters((rows) =>
                        rows.filter((p) => p.id !== parameter.id),
                      )
                    }
                  >
                    <Trash2 size={14} /> Remove
                  </button>
                </div>
              </fieldset>
            );
          })}
          <Button
            type="button"
            variant="secondary"
            disabled={parameters.length >= 20}
            onClick={() => setParameters((rows) => [...rows, newParameter()])}
          >
            <Plus size={16} /> Add parameter
          </Button>
          {definition && (
            <Field label="Status">
              <select
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as "Active" | "Inactive")
                }
              >
                <option>Active</option>
                <option>Inactive</option>
              </select>
            </Field>
          )}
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
function EntryForm({
  definition,
  entry,
  onClose,
}: {
  definition: CustomTrackingDefinition;
  entry?: CustomTrackingEntry;
  onClose: () => void;
}) {
  const { saveOperationalRecord } = useStore();
  const [recordId] = useState(() => entry?.id ?? newId());
  const [date, setDate] = useState(entry?.date ?? today());
  const [values, setValues] = useState<Record<string, string>>(() =>
    entry ? entryParameterValues(entry) : {},
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError("");
    const stamp = new Date().toISOString();
    try {
      const parsed = customTrackingEntrySchema.safeParse({
        id: recordId,
        projectId: definition.projectId,
        definitionId: definition.id,
        date,
        value: definition.parameters ? "" : (values.value ?? ""),
        ...(definition.parameters ? { values } : {}),
        createdAt: entry?.createdAt ?? stamp,
        updatedAt: stamp,
      });
      if (!parsed.success)
        throw new Error(
          parsed.error.issues[0]?.message ?? "Check the record details.",
        );
      const record = parsed.data;
      validateMetricEntry(definition, record);
      setSaving(true);
      await saveOperationalRecord("customTrackingEntries", record);
      toast.success(entry ? "Record corrected." : "Record added.");
      onClose();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save the record.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={
        entry
          ? `Edit ${definition.name} record`
          : `Add ${definition.name} record`
      }
      description="The record date determines which dashboard period includes this entry."
    >
      <form onSubmit={submit}>
        <fieldset disabled={saving} className="metric-form-fields">
          <Field label="Record date" required>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
          {metricParameters(definition).map((p) => (
            <Field
              key={p.id}
              label={`${p.name}${p.unit ? ` (${p.unit})` : ""}`}
              required={p.required}
            >
              {p.dataType === "yes_no" ? (
                <select
                  required={p.required}
                  value={values[p.id] ?? ""}
                  onChange={(e) =>
                    setValues({ ...values, [p.id]: e.target.value })
                  }
                >
                  <option value="">
                    {p.required ? "Choose Yes or No" : "Not recorded"}
                  </option>
                  <option>Yes</option>
                  <option>No</option>
                </select>
              ) : p.dataType === "text" ? (
                <textarea
                  rows={2}
                  required={p.required}
                  maxLength={2000}
                  value={values[p.id] ?? ""}
                  onChange={(e) =>
                    setValues({ ...values, [p.id]: e.target.value })
                  }
                />
              ) : (
                <input
                  type={p.dataType === "number" ? "number" : "date"}
                  step={p.dataType === "number" ? "any" : undefined}
                  required={p.required}
                  value={values[p.id] ?? ""}
                  onChange={(e) =>
                    setValues({ ...values, [p.id]: e.target.value })
                  }
                />
              )}
            </Field>
          ))}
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
            {saving ? "Saving…" : entry ? "Save correction" : "Save record"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
function displayValue(
  entry: CustomTrackingEntry,
  parameter: TrackingParameter,
) {
  const value = entryParameterValues(entry)[parameter.id];
  if (value === undefined || value.trim() === "")
    return <span className="text-muted">—</span>;
  if (parameter.dataType === "number")
    return `${number(Number(value))}${parameter.unit ? ` ${parameter.unit}` : ""}`;
  if (parameter.dataType === "date") return displayDate(value);
  return value;
}
export function CustomTrackingPage({
  projectId,
  metricId = "",
}: {
  projectId: string;
  metricId?: string;
}) {
  const { db, role } = useStore();
  const [editor, setEditor] = useState<{
    metric: CustomTrackingDefinition | "new";
    group: TrackingGroup;
  } | null>(null);
  const [entryEditor, setEntryEditor] = useState<
    CustomTrackingEntry | "new" | null
  >(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const definition = db.customTrackingDefinitions.find(
    (row) => row.projectId === projectId && row.id === metricId,
  );
  const entries = db.customTrackingEntries
    .filter(
      (row) =>
        row.projectId === projectId &&
        row.definitionId === metricId &&
        (!from || row.date >= from) &&
        (!to || row.date <= to),
    )
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
    );
  if (metricId && !definition)
    return (
      <PageHeading
        title="Tracking metric unavailable"
        description="This metric does not belong to the selected site. Choose a metric from its sidebar."
      />
    );
  return (
    <>
      <PageHeading
        title={definition?.name ?? "Manage Metrics"}
        description={
          definition
            ? definition.description || "Enter and review this site's records."
            : "Create tracking groups and configure the metrics your site team records."
        }
        action={
          definition ? (
            <Button
              disabled={definition.status !== "Active"}
              onClick={() => setEntryEditor("new")}
            >
              <Plus size={16} /> Add record
            </Button>
          ) : undefined
        }
      />
      {!definition ? (
        <TrackingWorkspaceSettings
          projectId={projectId}
          onEditMetric={(metric, group) => setEditor({ metric, group })}
        />
      ) : (
        <>
          <div className="metric-record-toolbar">
            <Link href="/custom-tracking">Manage Metrics</Link>
            <Badge>{definition.status}</Badge>
            <div className="metric-history-filter">
              <Field label="From">
                <input
                  type="date"
                  value={from}
                  max={to || undefined}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </Field>
              <Field label="To">
                <input
                  type="date"
                  value={to}
                  min={from || undefined}
                  onChange={(e) => setTo(e.target.value)}
                />
              </Field>
              {(from || to) && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setFrom("");
                    setTo("");
                  }}
                >
                  Clear dates
                </Button>
              )}
            </div>
          </div>
          {definition.status !== "Active" && (
            <p className="info-note">
              This metric is inactive. Existing records remain available for
              review and correction.
            </p>
          )}
          <section
            className="tracking-section"
            aria-label={`${definition.name} recorded values`}
          >
            <div className="section-heading">
              <h2>Recorded values</h2>
              <span>
                {entries.length} {entries.length === 1 ? "record" : "records"}
              </span>
            </div>
            <Table
              rows={entries}
              columns={[
                {
                  id: "record-date",
                  title: "Record date",
                  render: (row: CustomTrackingEntry) => displayDate(row.date),
                },
                ...metricParameters(definition).map((p) => ({
                  id: p.id,
                  title: `${p.name}${p.unit ? ` (${p.unit})` : ""}`,
                  render: (row: CustomTrackingEntry) => displayValue(row, p),
                })),
                {
                  id: "record-actions",
                  title: "",
                  render: (row: CustomTrackingEntry) => (
                    <Button
                      variant="ghost"
                      onClick={() => setEntryEditor(row)}
                      aria-label={`Edit record from ${displayDate(row.date)}`}
                    >
                      Edit
                    </Button>
                  ),
                },
              ]}
              empty="No records in this period"
            />
          </section>
        </>
      )}
      {role === "Super Admin" && editor && (
        <MetricForm
          projectId={projectId}
          definition={editor.metric === "new" ? undefined : editor.metric}
          initialGroup={editor.group}
          onClose={() => setEditor(null)}
        />
      )}
      {definition && entryEditor && (
        <EntryForm
          definition={definition}
          entry={entryEditor === "new" ? undefined : entryEditor}
          onClose={() => setEntryEditor(null)}
        />
      )}
    </>
  );
}
