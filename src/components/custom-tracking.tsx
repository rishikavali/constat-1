"use client";
import { SmartSelect } from "./smart-select";

import { useEntryWindow, EntryWindowNotice } from "./entry-edit-window";
import { RowActions } from "./records";
import { businessDay } from "@/lib/entry-edit-window";
import Link from "next/link";
import { useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import {
  customTrackingDefinitionSchema,
  customEntryDefinition,
  customMetricSnapshot,
  customTrackingEntrySchema,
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
import { displayDate, number } from "@/lib/format";
import { newId } from "@/lib/id";
import { useStore } from "./store";
import { Badge, Button, Field, Modal, PageHeading, Table } from "./ui";
import { TrackingWorkspaceSettings } from "./tracking-workspace";
import { MetricParametersEditor, newParameter } from "./tracking-parameters";

export function MetricForm({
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
  const [originalDefinition] = useState(definition);
  const [revision] = useState(() => ({
    mode: definition ? "edit" as const : "create" as const,
    metricUpdatedAt: definition?.serverUpdatedAt ?? null,
    workspaceUpdatedAt: siteTrackingWorkspace(db, projectId).serverUpdatedAt ?? null,
  }));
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
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const workActivity = !definition && initialGroup === "Daily Work";
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError("");
    const stamp = new Date().toISOString();
    const parsed = customTrackingDefinitionSchema.safeParse({
      serverUpdatedAt: originalDefinition?.serverUpdatedAt,
      id: metricId,
      projectId,
      name,
      description,
      parameters,
      status,
      dataType: originalDefinition?.dataType ?? "text",
      unit: originalDefinition?.unit ?? "",
      showOnDashboard:
        status === "Active" && (originalDefinition?.showOnDashboard ?? false),
      createdAt: originalDefinition?.createdAt ?? stamp,
      updatedAt: stamp,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the metric details.");
      return;
    }
    setSaving(true);
    try {
      await saveTrackingMetric(parsed.data, group, revision);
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
      title={definition ? "Configure tracking metric" : workActivity ? "Add work activity" : "Add metric"}
      description={`Define the parameters for ${workspaceTrackingGroups(siteTrackingWorkspace(db, projectId)).find((item) => item.id === group)?.name ?? "this group"}.`}
    >
      <form className="metric-configuration-form" onSubmit={submit}>
        <fieldset disabled={saving} className="metric-form-fields">
          <div className="form-grid">
            <Field label={workActivity ? "Activity name" : "Metric name"} required>
              <input
                required
                maxLength={200}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={workActivity ? "e.g. Earthwork" : "e.g. Drilling"}
              />
            </Field>
            {definition && (
              <Field label="Sidebar group" required>
                <SmartSelect
                  value={group}
                  onChange={(e) => setGroup(e.target.value as TrackingGroup)}
                >
                  {workspaceTrackingGroups(siteTrackingWorkspace(db, projectId))
                    .filter((item) => !item.deleted)
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                        {item.hidden ? " (hidden)" : ""}
                      </option>
                    ))}
                </SmartSelect>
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
          <MetricParametersEditor
            parameters={parameters}
            setParameters={setParameters}
            reorderable
            guidance={
              hasHistory
                ? "Changes create a new configuration version for future entries. Earlier records retain their original fields, types, units and values. Units are kept separate without automatic conversion."
                : "Configure fields in the order your team should enter them."
            }
          />
          {definition && (
            <Field label="Status">
              <SmartSelect
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as "Active" | "Inactive")
                }
              >
                <option>Active</option>
                <option>Inactive</option>
              </SmartSelect>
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
            {saving ? "Saving…" : workActivity ? "Save activity" : "Save metric"}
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
  const window = useEntryWindow(entry);
  const [configuration] = useState(() =>
    entry
      ? customEntryDefinition(entry, definition)
      : customMetricSnapshot(definition),
  );
  const [recordId] = useState(() => entry?.id ?? newId());
  const [date, setDate] = useState(entry?.date ?? businessDay());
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
      window.check(date);
      const parsed = customTrackingEntrySchema.safeParse({
        id: recordId,
        projectId: definition.projectId,
        definitionId: definition.id,
        definition: configuration,
        date,
        value: configuration.parameters ? "" : (values.value ?? ""),
        ...(configuration.parameters ? { values } : {}),
        createdAt: entry?.createdAt ?? stamp,
        updatedAt: stamp,
      });
      if (!parsed.success)
        throw new Error(
          parsed.error.issues[0]?.message ?? "Check the record details.",
        );
      const record = parsed.data;
      validateMetricEntry(configuration, record);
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
          ? `Edit ${configuration.name} record`
          : `Add ${configuration.name} record`
      }
      description={`Version ${configuration.version ?? 1}. ${entry ? "This record keeps its original fields and units." : "The record date determines its dashboard period."}`}
    >
      <form onSubmit={submit}>
        <EntryWindowNotice record={entry} date={date}/>
        <fieldset disabled={saving || window.locked} className="metric-form-fields">
          <Field label="Record date" required>
            <input
              type="date"
              {...window.dateProps}
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
          {metricParameters(configuration).map((p) => (
            <Field
              key={p.id}
              label={`${p.name}${p.unit ? ` (${p.unit})` : ""}`}
              required={p.required}
            >
              {p.dataType === "yes_no" ? (
                <SmartSelect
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
                </SmartSelect>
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
          <Button type="submit" disabled={saving || window.locked || window.isDateLocked(date)}>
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
  const { db, role, readOnly } = useStore();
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
              disabled={readOnly || definition.status !== "Active"}
              onClick={() => setEntryEditor("new")}
            >
              <Plus size={16} /> Add record
            </Button>
          ) : undefined
        }
      />
      {!definition ? (
        <TrackingWorkspaceSettings
          key={projectId}
          projectId={projectId}
          onEditMetric={(metric, group) => setEditor({ metric, group })}
        />
      ) : (
        <>
          <div className="metric-record-toolbar">
            {siteTrackingWorkspace(db, projectId).customItems.some(item => item.definitionId === metricId && item.group === "Daily Work") && (
              <Link href="/work-activities">Work activities & history</Link>
            )}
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
                {
                  id: "configuration",
                  title: "Configuration",
                  render: (row: CustomTrackingEntry) =>
                    `Version ${customEntryDefinition(row, definition).version ?? 1}`,
                },
                {
                  id: "recorded-values",
                  title: "Recorded values",
                  render: (row: CustomTrackingEntry) =>
                    metricParameters(
                      customEntryDefinition(row, definition),
                    ).map((p) => (
                      <div key={p.id}>
                        {p.name}: {displayValue(row, p)}
                      </div>
                    )),
                },
                {
                  id: "record-actions",
                  title: "",
                  render: (row: CustomTrackingEntry) => (
                    <RowActions record={row} onEdit={() => setEntryEditor(row)} disabled={readOnly}/>
                  ),
                },
              ]}
              empty="No records in this period"
              illustration={db.customTrackingEntries.some((row) => row.projectId === projectId && row.definitionId === metricId)
                ? undefined : "records"}
            />
          </section>
        </>
      )}
      {!readOnly && role === "Super Admin" && editor && (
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
