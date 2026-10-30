"use client";
import { useEntryWindow, EntryWindowNotice } from "./entry-edit-window";
import { businessDay } from "@/lib/entry-edit-window";
import { RowActions } from "./records";
import { useState } from "react";
import { toast } from "sonner";
import {
  defaultMetricConfiguration,
  type DefaultMetricId,
  type TrackingValues,
} from "@/lib/default-tracking";
import {
  recordedMaterialStock,
  hasVersionedDependencies,
  effectiveEntryParameters,
  versionedEntryPayload,
  flexibleTemplate,
  legacyMetricRecords,
  recordDefinition,
  trackingConsequences,
  validateVersionedValues,
  type VersionedTrackingEntry,
} from "@/lib/versioned-tracking";
import { newId } from "@/lib/id";
import { displayDate } from "@/lib/format";
import { canWrite } from "@/lib/permissions";
import { defaultTrackingCatalog } from "@/lib/default-tracking";
import type { Collection } from "@/lib/models";
import { useStore } from "./store";
import { Button, Modal, ModalDismiss, PageHeading } from "./ui";
import { CloudMediaImage } from "./cloud-media";
import { DefaultTrackingFields } from "./default-tracking-fields";
import {
  defaultTrackingValue,
  LegacyHistoryProvider,
  TrackingDefinitionProvider,
} from "./tracking-display";

export function VersionedTrackingPage({
  id,
  projectId,
  legacy,
}: {
  id: DefaultMetricId;
  projectId: string;
  legacy: React.ReactNode;
}) {
  const { db, role, readOnly } = useStore(),
    config = defaultMetricConfiguration(db, projectId, id);
  const entries = db.defaultTrackingEntries.filter(
    (r) => r.projectId === projectId && r.metricId === id,
  );
  const old = legacyMetricRecords(db, projectId, id),
    baseline = recordDefinition(
      old[0] ?? {},
      db.trackingWorkspaces
        .find((w) => w.projectId === projectId)
        ?.defaultMetricVersions?.find((v) => v.id === id && v.version === 1) ??
        config,
    );
  const [editing, setEditing] = useState<VersionedTrackingEntry | "new" | null>(
      null,
    ),
    [view, setView] = useState<VersionedTrackingEntry | null>(null);
  if (
    !flexibleTemplate(config) &&
    !entries.length &&
    !hasVersionedDependencies(db, projectId, id)
  )
    return legacy;
  const writable = !readOnly && canWrite(
    role,
    defaultTrackingCatalog[id].collection as Collection,
  );
  const consequences = trackingConsequences(config);
  const stock = recordedMaterialStock(db, projectId, id);
  return (
    <>
      <PageHeading
        title={config.name}
        description={config.description}
        action={
          writable ? (
            <Button onClick={() => setEditing("new")}>Add entry</Button>
          ) : undefined
        }
      />
      <p className="hint">
        Configuration version {config.version ?? 1}. Each entry retains the
        fields and units used when it was created.
      </p>
      {consequences.length > 0 && (
        <details className="tracking-removed">
          <summary>Calculations and workflows</summary>
          <ul>
            {consequences.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </details>
      )}
      {stock.length > 0 &&
        config.parameters.some(
          (p) => p.id === "quantity" && p.dataType === "number",
        ) &&
        config.parameters.some(
          (p) => p.id === "type" && p.dataType === "text",
        ) && (
          <div className="panel">
            <h2>Stock by recorded unit</h2>
            <p className="hint">
              All dates. Units remain separate; no conversion is applied.
            </p>
            {stock.map((row) => (
              <p key={row.unit}>
                <strong>
                  {row.available.toLocaleString("en-IN")}{" "}
                  {row.unit || "(no unit)"}
                </strong>{" "}
                available · {row.received.toLocaleString("en-IN")} received ·{" "}
                {row.consumed.toLocaleString("en-IN")} consumed
              </p>
            ))}
          </div>
        )}
      <div className="panel">
        <h2>Recorded entries</h2>
        {!entries.length ? (
          <p className="hint">No entries in this configuration yet.</p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Configuration</th>
                  <th>Recorded values</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {entries
                  .toSorted((a, b) => b.date.localeCompare(a.date))
                  .map((entry) => (
                    <tr key={entry.id}>
                      <td>{displayDate(entry.date)}</td>
                      <td>Version {entry.definition.version ?? 1}</td>
                      <td>
                        {entry.definition.parameters.map((p) => (
                          <div key={p.id}>
                            {p.name}:{" "}
                            {id === "diesel" &&
                            ["photo", "billPhoto"].includes(p.id) &&
                            p.dataType === "text" &&
                            entry.values[p.id]
                              ? "Photo available"
                              : defaultTrackingValue(
                                  entry.values[p.id],
                                  p.dataType,
                                  p.unit,
                                )}
                          </div>
                        ))}
                      </td>
                      <td>
                        <RowActions record={entry} onView={() => setView(entry)} onEdit={writable ? () => setEditing(entry) : undefined}/>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <details className="tracking-removed">
        <summary>
          Original workflow and historical records ({old.length})
        </summary>
        <p className="hint">
          Earlier records retain their original structure and calculations. Use
          Add entry above for the current configuration.
        </p>
        <LegacyHistoryProvider>
          <TrackingDefinitionProvider config={baseline}>
            {legacy}
          </TrackingDefinitionProvider>
        </LegacyHistoryProvider>
      </details>
      {editing && (
        <VersionedEntryForm
          key={editing === "new" ? "new" : editing.id}
          id={id}
          projectId={projectId}
          record={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {view && (
        <Modal
          open
          title={`${view.definition.name} · version ${view.definition.version ?? 1}`}
          onClose={() => setView(null)}
        >
          <dl className="details">
            {view.definition.parameters.map((p) => (
              <div key={p.id}>
                <dt>
                  {p.name}
                  {p.unit ? ` (${p.unit})` : ""}
                </dt>
                <dd>
                  {id === "diesel" &&
                  ["photo", "billPhoto"].includes(p.id) &&
                  p.dataType === "text" &&
                  view.values[p.id] ? (
                    <CloudMediaImage
                      path={view.values[p.id]}
                      alt={p.name}
                      className="detail-photo"
                    />
                  ) : (
                    defaultTrackingValue(view.values[p.id], p.dataType, "")
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </Modal>
      )}
    </>
  );
}
function VersionedEntryForm({
  id,
  projectId,
  record,
  onClose,
}: {
  id: DefaultMetricId;
  projectId: string;
  record?: VersionedTrackingEntry;
  onClose: () => void;
}) {
  const { db, saveOperationalRecord } = useStore();
  const window = useEntryWindow(record);
  const [definition] = useState(
      () => record?.definition ?? defaultMetricConfiguration(db, projectId, id),
    ),
    [values, setValues] = useState<TrackingValues>(
      record?.values ??
        Object.fromEntries(
          definition.parameters
            .filter((p) => p.id === "date" && p.dataType === "date")
            .map((p) => [p.id, businessDay()]),
        ),
    ),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false),
    [busyCount, setBusyCount] = useState(0),
    [entryId] = useState(() => record?.id ?? newId());
  const workDate = definition.parameters.some(p => p.id === "date" && p.dataType === "date") && values.date ? values.date : record?.date ?? businessDay();
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      window.check(workDate);
      validateVersionedValues(definition, values);
      const stamp = new Date().toISOString();
      await saveOperationalRecord("defaultTrackingEntries", {
        id: entryId,
        projectId,
        metricId: id,
        definition,
        values: versionedEntryPayload(definition, values, !record),
        date:
          definition.parameters.some(
            (p) => p.id === "date" && p.dataType === "date",
          ) && values.date
            ? values.date
            : (record?.date ?? businessDay()),
        createdAt: record?.createdAt ?? stamp,
        updatedAt: stamp,
      });
      toast.success("Record saved.");
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save entry.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={`${record ? "Edit" : "Add"} ${definition.name}`}
      description={`Version ${definition.version ?? 1}. ${record ? "This record keeps its original fields and units." : "Saved changes apply only to this site."}`}
    >
      <form className="record-form" onSubmit={save}>
        <EntryWindowNotice record={record} date={workDate}/>
        <fieldset className="metric-form-fields form-fields" disabled={saving || window.locked}>
          <DefaultTrackingFields
            onBusyChange={(busy) => setBusyCount((n) => n + (busy ? 1 : -1))}
            all
            workDateProps={window.dateProps}
            config={{
              ...definition,
              parameters: effectiveEntryParameters(definition, values),
            }}
            values={values}
            onChange={setValues}
            isNew
          />
        </fieldset>
        {error && (
          <p role="alert" className="form-error">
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
          <Button type="submit" disabled={window.locked || window.isDateLocked(workDate) || saving || busyCount > 0}>
            {saving ? "Saving…" : "Save record"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
