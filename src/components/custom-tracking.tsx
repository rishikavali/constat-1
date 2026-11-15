"use client";
import { SmartSelect } from "./smart-select";

import { useEntryWindow, EntryWindowNotice } from "./entry-edit-window";
import { CompactRecordActions } from "./compact-record-actions";
import { businessDay } from "@/lib/entry-edit-window";
import Link from "next/link";
import { useRef, useState } from "react";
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
import { recordFieldColumns, recordedFieldLabel, recordedFields, recordedFieldValue, type RecordedField } from "@/lib/custom-record-presentation";
import { newId } from "@/lib/id";
import { useStore } from "./store";
import { openReportingPeriodSelector, ReportingDateRange, useReportingPeriod } from "./reporting-period";
import { viewableRecordCount } from "@/lib/record-list-state";
import { Badge, Button, Field, Modal, ModalDismiss, PageHeading, Table } from "./ui";
import { TrackingWorkspaceSettings } from "./tracking-workspace";
import { invalidTrackingField, MetricParametersEditor, newParameter } from "./tracking-parameters";
import { isWorkItem } from "@/lib/work-sheet";
import { WorkItemRecordsPage } from "./work-sheet";
import { dropdownFieldLabel, inlineDropdownValue, linkActivityListField, linkedFieldValue, linkedMetricChoices, linkedMetricSources, parseDropdownValue } from "@/lib/linked-metric";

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
  const allLinkSources = linkedMetricSources(db, projectId, null, definition?.id);
  const linkSources = allLinkSources.filter(source => source.groupId === group);
  const [status, setStatus] = useState(definition?.status ?? "Active");
  const workItem = !!definition && isWorkItem(definition);
  const [metricRole, setMetricRole] = useState(definition?.metricRole ?? "activity");
  const [parameters, setParameters] = useState<TrackingParameter[]>(() =>
    definition ? metricParameters(definition) : [newParameter()],
  );
  const linkedListId = parameters.find(field => field.dataType === "dropdown" && field.sourceMetricId)?.sourceMetricId ?? "";
  const [initialDraft] = useState(() => ({ name, description, group, status, metricRole, parameters }));
  const changed = JSON.stringify({ name, description, group, status, metricRole, parameters }) !== JSON.stringify(initialDraft);
  const [detailsOpen, setDetailsOpen] = useState(!definition);
  const [expandedField, setExpandedField] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<{ id: string; key?: string; nonce: number }>();
  const invalidSerial = useRef(0);
  const nameRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const workMetric = !definition && initialGroup === "Daily Work";
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving || (definition && !changed)) return;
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
      metricRole: workItem ? "activity" : metricRole,
      dataType: originalDefinition?.dataType ?? "text",
      unit: originalDefinition?.unit ?? "",
      showOnDashboard:
        status === "Active" && (originalDefinition?.showOnDashboard ?? false),
      createdAt: originalDefinition?.createdAt ?? stamp,
      updatedAt: stamp,
    });
    if (!parsed.success) {
      const field = invalidTrackingField(parsed.error.issues, parameters, ++invalidSerial.current);
      setInvalidField(field);
      if (field) setExpandedField(field.id);
      else {
        setDetailsOpen(true);
        requestAnimationFrame(() => nameRef.current?.focus());
      }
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
      title={definition ? name : workMetric ? "Add tracking metric" : "Add metric"}
      description={`${workspaceTrackingGroups(siteTrackingWorkspace(db, projectId)).find((item) => item.id === group)?.name ?? "This group"} · ${metricRole === "register" && !workItem ? "List" : "Activity"}`}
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
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={workMetric ? "e.g. Blasting" : "e.g. Drilling"}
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
          {!workItem && <Field label="What will this metric track?" required>
            <SmartSelect value={metricRole} onChange={(event) => setMetricRole(event.target.value as "register" | "activity")}>
              <option value="activity">Record activity by date</option>
              <option value="register">Keep a list</option>
            </SmartSelect>
          </Field>}
          {definition && (
            <Field label="Status">
              <SmartSelect value={status} onChange={(e) => setStatus(e.target.value as "Active" | "Inactive")}>
                <option>Active</option>
                <option>Inactive</option>
              </SmartSelect>
            </Field>
          )}
          </div></details>
          {metricRole === "activity" && !workItem && <Field label="Link a list">
            <SmartSelect value={linkedListId} onChange={event => {
              const sourceId = event.target.value;
              if (!sourceId && linkedListId && parameters.length === 1) {
                setError("Add another field before removing the only linked field.");
                return;
              }
              const source = linkSources.find(item => item.id === sourceId) ?? null;
              if (sourceId && !source) return;
              if (source && !parameters.some(field => field.sourceMetricId === source.id) &&
                !parameters.some(field => field.sourceMetricId === linkedListId) && parameters.length >= 20) {
                setError("Field limit reached. Remove a field before linking a list.");
                return;
              }
              setParameters(rows => linkActivityListField(rows, linkedListId, source, newId()));
              setError("");
            }}>
              <option value="">No list linked</option>
              {linkedListId && !linkSources.some(source => source.id === linkedListId) &&
                <option value={linkedListId}>{allLinkSources.find(source => source.id === linkedListId)?.name ?? "Earlier list"} (outside this group)</option>}
              {linkSources.map(source => <option key={source.id} value={source.id}>{source.name}</option>)}
            </SmartSelect>
            {linkSources.length === 0 && <small className="hint">No lists available in this group.</small>}
          </Field>}
          <MetricParametersEditor
            parameters={parameters}
            setParameters={setParameters}
            reorderable
            linkSources={linkSources}
            invalidField={invalidField}
            expandedId={expandedField}
            setExpandedId={setExpandedField}
          />
        </fieldset>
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
          <Button type="submit" disabled={saving || (!!definition && !changed)}>
            {saving ? "Saving…" : definition ? "Save changes" : "Save metric"}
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
  const { db, mode, selection, cloudDomains, trackingViewMetricIds, trackingMetricIds, saveOperationalRecord } = useStore();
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
  const permittedSources = linkedMetricSources(db, definition.projectId, trackingViewMetricIds ?? trackingMetricIds);
  const entryFields = metricParameters(configuration);
  const orderedEntryFields = [...entryFields.filter(field => field.dataType === "dropdown" && field.sourceMetricId),
    ...entryFields.filter(field => !(field.dataType === "dropdown" && field.sourceMetricId))];
  const sourceState = (metricId: string) => {
    if (mode !== "supabase") return "ready";
    const domain = metricId === "machinery" ? "machinery" : metricId === "employees" || metricId === "non-technical-employees" ? "workforce" : "customTracking";
    const state = cloudDomains[domain];
    if (state.projectId !== definition.projectId || state.organizationId !== selection.companyId || state.loading) return "loading";
    return state.error ? "error" : "ready";
  };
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
        archivedAt: entry?.archivedAt ?? null,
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
      for (const parameter of metricParameters(configuration).filter(field => field.dataType === "dropdown")) {
        const value = values[parameter.id];
        if (!value) continue;
        const reference = parseDropdownValue(value);
        if (!reference) throw new Error(`Choose a valid ${parameter.name}.`);
        const unchanged = entry && entryParameterValues(entry)[parameter.id] === value;
        if (!unchanged && parameter.sourceMetricId && (reference.kind !== "record" ||
          sourceState(parameter.sourceMetricId) !== "ready" ||
          !permittedSources.some(source => source.id === parameter.sourceMetricId) ||
          !linkedMetricChoices(db, definition.projectId, parameter.sourceMetricId).some(choice => choice.id === reference.recordId && choice.active)))
          throw new Error(`${parameter.name} is no longer available. Choose an active source record.`);
      }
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
      description={entry ? "This record keeps its original fields and units." : "The record date determines its dashboard period."}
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
          {orderedEntryFields.map((p) => (
            <Field
              key={p.id}
              label={p.sourceMetricId
                ? `Select from ${permittedSources.find(source => source.id === p.sourceMetricId)?.name ?? p.name.replace(/^Select from /, "")}`
                : recordedFieldLabel(p)}
              required={p.required}
            >
              {p.dataType === "dropdown" ? (() => {
                const sourceId = p.sourceMetricId ?? "";
                const source = permittedSources.find(item => item.id === sourceId);
                const state = sourceId ? sourceState(sourceId) : "ready";
                const linkedChoices = source && state === "ready" ? linkedMetricChoices(db, definition.projectId, sourceId).filter(choice => choice.active) : [];
                const inlineChoices = p.choices ?? [];
                const current = values[p.id] ?? "";
                const currentRef = parseDropdownValue(current);
                const selectedSourceChoice = currentRef?.kind === "record" && sourceId && state === "ready"
                  ? linkedMetricChoices(db, definition.projectId, sourceId).find(choice => choice.id === currentRef.recordId)
                  : undefined;
                const currentStillActive = currentRef?.kind === "record"
                  ? linkedChoices.some(choice => choice.id === currentRef.recordId)
                  : inlineChoices.some(choice => choice.id === currentRef?.choiceId);
                return <>
                  <SmartSelect searchable required={p.required} disabled={!!sourceId && (!source || state !== "ready")}
                    value={current} onChange={event => setValues({ ...values, [p.id]: event.target.value })}>
                    <option value="">{p.required ? "Choose an item" : "Not selected"}</option>
                    {current && !currentStillActive && <option value={current}>{selectedSourceChoice?.label ?? currentRef?.label ?? "Earlier selection"}</option>}
                    {sourceId ? linkedChoices.map(choice => <option key={choice.id}
                      value={currentRef?.kind === "record" && choice.id === currentRef.recordId ? current : linkedFieldValue(sourceId, choice)}>{choice.pickerLabel}</option>)
                      : inlineChoices.map(choice => <option key={choice.id}
                        value={currentRef?.kind === "choice" && choice.id === currentRef.choiceId ? current : inlineDropdownValue(choice)}>{choice.label}</option>)}
                  </SmartSelect>
                  {sourceId && (state === "loading" ? <small className="hint">Loading source records…</small>
                    : state === "error" ? <small className="hint">Source records could not be loaded. Retry this page.</small>
                    : !source ? <small className="hint">You need access to the source metric to choose a record.</small>
                    : linkedChoices.length === 0 ? <small className="hint">No active records in {source.name} yet.</small> : null)}
                  {current && !currentStillActive && <small className="hint">This earlier selection is unavailable for new entries.</small>}
                </>;
              })() : p.dataType === "yes_no" ? (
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
          <ModalDismiss><Button
            type="button"
            variant="secondary"
            disabled={saving}
          >
            Cancel
          </Button></ModalDismiss>
          <Button type="submit" disabled={saving || window.locked || window.isDateLocked(date)}>
            {saving ? "Saving…" : entry ? "Save correction" : "Save record"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
function displayValue(value: string | undefined, parameter: TrackingParameter,
  db: ReturnType<typeof useStore>["db"], projectId: string, permittedMetricIds: readonly string[] | null) {
  if (value === undefined) return <span className="text-muted">—</span>;
  if (parameter.dataType === "dropdown")
    return dropdownFieldLabel(db, projectId, parameter, value, permittedMetricIds) ?? <span className="text-muted">Unavailable selection</span>;
  if (parameter.dataType === "number")
    return number(Number(value));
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
  const { db, role, readOnly, trackingViewMetricIds, trackingMetricIds, saveOperationalRecord } = useStore();
  const permittedMetricIds = trackingViewMetricIds ?? trackingMetricIds;
  const [editor, setEditor] = useState<{
    metric: CustomTrackingDefinition | "new";
    group: TrackingGroup;
  } | null>(null);
  const [entryEditor, setEntryEditor] = useState<
    CustomTrackingEntry | "new" | null
  >(null);
  const [view, setView] = useState<CustomTrackingEntry | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<CustomTrackingEntry | null>(null);
  const [archiveSaving, setArchiveSaving] = useState(false);
  const [archiveError, setArchiveError] = useState("");
  const { from, to, minimumDate } = useReportingPeriod();
  const definition = db.customTrackingDefinitions.find(
    (row) => row.projectId === projectId && row.id === metricId,
  );
  const scopedEntries = db.customTrackingEntries
    .filter(
      (row) =>
        row.projectId === projectId &&
        row.definitionId === metricId,
    );
  const entries = scopedEntries
    .filter((row) => (!from || row.date >= from) && (!to || row.date <= to))
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
    );
  const columns = definition ? recordFieldColumns(definition, entries) : [];
  const usedAsList = db.customTrackingDefinitions.some(row => row.projectId === projectId &&
    metricParameters(row).some(field => field.dataType === "dropdown" && field.sourceMetricId === `custom:${metricId}`));
  async function toggleArchive() {
    if (!archiveTarget || archiveSaving) return;
    setArchiveSaving(true);
    setArchiveError("");
    try {
      await saveOperationalRecord("customTrackingEntries", { ...archiveTarget,
        archivedAt: archiveTarget.archivedAt ? null : new Date().toISOString(), updatedAt: new Date().toISOString() });
      toast.success(archiveTarget.archivedAt ? "Record restored to dropdown choices." : "Record archived. Earlier selections remain readable.");
      setArchiveTarget(null);
    } catch (caught) {
      setArchiveError(caught instanceof Error ? caught.message : "Could not update this record.");
    } finally { setArchiveSaving(false); }
  }
  if (metricId && !definition)
    return (
      <PageHeading
        title="Tracking metric unavailable"
        description="This metric does not belong to the selected site. Choose a metric from its sidebar."
      />
    );
  if (definition && isWorkItem(definition)) return <WorkItemRecordsPage definition={definition} />;
  return (
    <>
      {definition && <PageHeading
        title={definition.name}
        description={definition.description || "Enter and review this site's records."}
        action={
          definition && !readOnly && definition.status === "Active" ? (
            <Button
              onClick={() => setEntryEditor("new")}
            >
              <Plus size={16} /> Add record
            </Button>
          ) : undefined
        }
      />}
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
              <Link href="/work-activities">Work Log & earlier records</Link>
            )}
            <Badge>{definition.status}</Badge>
            <div className="metric-history-filter"><ReportingDateRange compact summary /></div>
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
              className={`custom-record-table${columns.length <= 2 ? " custom-record-table-compact" : ""}`}
              rows={entries}
              recordList={{
                totalCount: viewableRecordCount(scopedEntries, minimumDate),
                periodCount: entries.length,
                onClear: () => {},
                onChangePeriod: openReportingPeriodSelector,
              }}
              action={!readOnly && definition.status === "Active" ? <Button onClick={() => setEntryEditor("new")}>Add record</Button> : undefined}
              columns={[
                {
                  id: "record-date",
                  title: "Date",
                  render: (row: CustomTrackingEntry) => <>{displayDate(row.date)}{row.archivedAt && <span className="text-muted"> · Archived</span>}</>,
                },
                ...columns.map((column: RecordedField) => ({
                  id: column.key,
                  title: column.heading,
                  className: column.parameter.dataType === "number" ? "custom-record-numeric" : "custom-record-value",
                  render: (row: CustomTrackingEntry) => displayValue(recordedFieldValue(row, definition, column), column.parameter, db, projectId, permittedMetricIds),
                })),
                {
                  id: "record-actions",
                  title: "Actions",
                  render: (row: CustomTrackingEntry) => (
                    <CompactRecordActions name={`${definition.name} ${displayDate(row.date)}`} record={row} onView={() => setView(row)}
                      onEdit={readOnly ? undefined : () => setEntryEditor(row)}
                      onArchive={!readOnly && usedAsList && !row.archivedAt ? () => setArchiveTarget(row) : undefined}
                      onRestore={!readOnly && usedAsList && row.archivedAt ? () => setArchiveTarget(row) : undefined} />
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
      {definition && view && (
        <Modal open title={`${view.definition?.name ?? definition.name} record details`} description="Saved details for this site." onClose={() => setView(null)}>
          <dl className="details custom-record-details">
            <div><dt>Record date</dt><dd>{displayDate(view.date)}</dd></div>
            {recordedFields(view, definition).map((parameter) => {
              const value = entryParameterValues(view)[parameter.id];
              return <div key={parameter.id}>
                <dt>{recordedFieldLabel(parameter)}</dt>
                <dd>{displayValue(value === undefined || value.trim() === "" ? undefined : value, parameter, db, projectId, permittedMetricIds)}</dd>
              </div>;
            })}
          </dl>
          <div className="form-actions"><ModalDismiss><Button type="button" variant="secondary">Close</Button></ModalDismiss></div>
        </Modal>
      )}
      {archiveTarget && <Modal open title={archiveTarget.archivedAt ? "Restore record to dropdown choices?" : "Archive record?"}
        description={archiveTarget.archivedAt ? "This record will be available for new selections again." : "This record will leave new dropdown choices. Saved entries retain their selection."}
        onClose={() => { if (!archiveSaving) setArchiveTarget(null); }}>
        {archiveError && <p className="form-error" role="alert">{archiveError}</p>}
        <div className="form-actions"><ModalDismiss><Button type="button" variant="secondary" disabled={archiveSaving}>Cancel</Button></ModalDismiss>
          <Button type="button" disabled={archiveSaving} onClick={() => void toggleArchive()}>
            {archiveSaving ? "Saving…" : archiveTarget.archivedAt ? "Restore record" : "Archive record"}
          </Button></div>
      </Modal>}
    </>
  );
}
