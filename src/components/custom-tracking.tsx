"use client";

import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import {
  customTrackingDataTypes,
  customTrackingDefinitionSchema,
  customTrackingEntrySchema,
  customTrackingTypeLabels,
  validateCustomTrackingValue,
  type CustomTrackingDefinition,
  type CustomTrackingEntry,
} from "@/lib/custom-tracking";
import { displayDate, number, today } from "@/lib/format";
import { newId } from "@/lib/id";
import { useStore } from "./store";
import { Badge, Button, Confirm, Field, Modal, PageHeading, Table } from "./ui";
import { RowActions } from "./records";
import { TrackingWorkspaceSettings } from "./tracking-workspace";

function DefinitionForm({
  projectId,
  definition,
  hasHistory,
  onClose,
}: {
  projectId: string;
  definition?: CustomTrackingDefinition;
  hasHistory: boolean;
  onClose: () => void;
}) {
  const { saveOperationalRecord } = useStore();
  const [name, setName] = useState(definition?.name ?? "");
  const [description, setDescription] = useState(definition?.description ?? "");
  const [dataType, setDataType] = useState(
    definition?.dataType ?? ("number" as const),
  );
  const [unit, setUnit] = useState(definition?.unit ?? "");
  const [showOnDashboard, setShowOnDashboard] = useState(
    definition?.showOnDashboard ?? false,
  );
  const [status, setStatus] = useState(
    definition?.status ?? ("Active" as const),
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    const stamp = new Date().toISOString();
    const result = customTrackingDefinitionSchema.safeParse({
      id: definition?.id ?? newId(),
      projectId,
      name,
      description,
      dataType,
      unit: dataType === "number" ? unit : "",
      showOnDashboard:
        dataType === "number" && status === "Active" && showOnDashboard,
      status,
      createdAt: definition?.createdAt ?? stamp,
      updatedAt: stamp,
    });
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? "Check the details.");
      return;
    }
    if (saving) return;
    setSaving(true);
    try {
      await saveOperationalRecord("customTrackingDefinitions", result.data);
      toast.success(
        definition
          ? "Tracking definition updated."
          : "Tracking definition added.",
      );
      onClose();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not save the definition.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={
        definition ? "Edit tracking definition" : "Add tracking definition"
      }
      description="Set what this project should record."
    >
      <form onSubmit={submit}>
        <div className="form-fields">
          <Field label="Name" required>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field label="Description">
            <textarea
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Optional guidance for the site team…"
            />
          </Field>
          <Field label="Data type" required>
            <select
              value={dataType}
              disabled={hasHistory}
              onChange={(event) => {
                const next = event.target.value as typeof dataType;
                setDataType(next);
                if (next !== "number") {
                  setUnit("");
                  setShowOnDashboard(false);
                }
              }}
            >
              {customTrackingDataTypes.map((type) => (
                <option value={type} key={type}>
                  {customTrackingTypeLabels[type]}
                </option>
              ))}
            </select>
          </Field>
          {dataType === "number" && (
            <Field label="Unit">
              <input
                value={unit}
                disabled={hasHistory}
                onChange={(event) => setUnit(event.target.value)}
                placeholder="For example: m³, hours or bags"
              />
            </Field>
          )}
          {definition && (
            <Field label="Status" required>
              <select
                value={status}
                onChange={(event) => {
                  const next = event.target.value as "Active" | "Inactive";
                  setStatus(next);
                  if (next === "Inactive") setShowOnDashboard(false);
                }}
              >
                <option>Active</option>
                <option>Inactive</option>
              </select>
            </Field>
          )}
          {dataType === "number" && status === "Active" && (
            <label className="tracking-checkbox">
              <input
                type="checkbox"
                checked={showOnDashboard}
                onChange={(event) => setShowOnDashboard(event.target.checked)}
              />
              <span>
                <strong>Show on project dashboard</strong>
                <small>
                  The dashboard will show the sum for its selected date range.
                </small>
              </span>
            </label>
          )}
          {hasHistory && (
            <p className="hint">
              Type and unit are locked because this definition has recorded
              values.
            </p>
          )}
          {error && (
            <div className="error-message" role="alert">
              {error}
            </div>
          )}
        </div>
        <div className="form-actions">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving
              ? "Saving…"
              : definition
                ? "Save changes"
                : "Add definition"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function EntryForm({
  projectId,
  definitions,
  entry,
  onClose,
}: {
  projectId: string;
  definitions: CustomTrackingDefinition[];
  entry?: CustomTrackingEntry;
  onClose: () => void;
}) {
  const { saveOperationalRecord } = useStore();
  const [definitionId, setDefinitionId] = useState(
    entry?.definitionId ?? definitions[0]?.id ?? "",
  );
  const [date, setDate] = useState(entry?.date ?? today());
  const [value, setValue] = useState(entry?.value ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const definition = definitions.find((row) => row.id === definitionId);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    if (!definition) {
      setError("Choose a tracking parameter.");
      return;
    }
    if (saving) return;
    setSaving(true);
    try {
      validateCustomTrackingValue(definition, value);
      const stamp = new Date().toISOString();
      const result = customTrackingEntrySchema.safeParse({
        id: entry?.id ?? newId(),
        projectId,
        definitionId,
        date,
        value: value.trim(),
        createdAt: entry?.createdAt ?? stamp,
        updatedAt: stamp,
      });
      if (!result.success)
        throw new Error(result.error.issues[0]?.message ?? "Check the entry.");
      await saveOperationalRecord("customTrackingEntries", result.data);
      toast.success(
        entry ? "Tracking entry corrected." : "Tracking entry saved.",
      );
      onClose();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save the entry.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={entry ? "Correct tracking entry" : "Add tracking entry"}
      description="Record a dated value for this project."
    >
      <form onSubmit={submit}>
        <div className="form-fields">
          <Field label="Parameter" required>
            <select
              value={definitionId}
              disabled={!!entry}
              onChange={(event) => {
                setDefinitionId(event.target.value);
                setValue("");
              }}
            >
              <option value="" disabled>
                Select a parameter
              </option>
              {definitions.map((row) => (
                <option value={row.id} key={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Record date" required>
            <input
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </Field>
          {definition && (
            <Field
              label={`Value${definition.unit ? ` (${definition.unit})` : ""}`}
              required
            >
              {definition.dataType === "yes_no" ? (
                <select
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                >
                  <option value="" disabled>
                    Choose Yes or No
                  </option>
                  <option>Yes</option>
                  <option>No</option>
                </select>
              ) : definition.dataType === "text" ? (
                <textarea
                  rows={3}
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                />
              ) : (
                <input
                  type={definition.dataType === "date" ? "date" : "number"}
                  step={definition.dataType === "number" ? "any" : undefined}
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                />
              )}
            </Field>
          )}
          {definition?.description && (
            <p className="hint tracking-guidance">{definition.description}</p>
          )}
          {entry && definition?.status === "Inactive" && (
            <p className="info-note">
              This parameter is inactive. You can correct this saved value, but
              no new entries can be added.
            </p>
          )}
          {error && (
            <div className="error-message" role="alert">
              {error}
            </div>
          )}
        </div>
        <div className="form-actions">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : entry ? "Save correction" : "Save entry"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function displayValue(
  entry: CustomTrackingEntry,
  definition: CustomTrackingDefinition,
) {
  if (definition.dataType === "number")
    return `${number(Number(entry.value))}${definition.unit ? ` ${definition.unit}` : ""}`;
  if (definition.dataType === "date") return displayDate(entry.value);
  return entry.value;
}

export function CustomTrackingPage({ projectId, metricId = "" }: { projectId: string; metricId?: string }) {
  const { db, role, saveOperationalRecord, deleteOperationalRecord } =
    useStore();
  const isAdmin = role === "Super Admin";
  const [definitionEditor, setDefinitionEditor] = useState<
    CustomTrackingDefinition | "new" | null
  >(null);
  const [entryEditor, setEntryEditor] = useState<
    CustomTrackingEntry | "new" | null
  >(null);
  const [deleting, setDeleting] = useState<CustomTrackingDefinition | null>(
    null,
  );
  const [filter, setFilter] = useState(metricId);
  const [busyDefinitionId, setBusyDefinitionId] = useState("");

  const definitions = useMemo(
    () =>
      db.customTrackingDefinitions
        .filter((row) => row.projectId === projectId)
        .sort((a, b) =>
          a.status === b.status
            ? a.name.localeCompare(b.name)
            : a.status === "Active"
              ? -1
              : 1,
        ),
    [db.customTrackingDefinitions, projectId],
  );
  const activeDefinitions = definitions.filter(
    (row) => row.status === "Active" && (!metricId || row.id === metricId),
  );
  const entries = useMemo(
    () =>
      db.customTrackingEntries
        .filter(
          (row) =>
            row.projectId === projectId &&
            (!filter || row.definitionId === filter),
        )
        .sort(
          (a, b) =>
            b.date.localeCompare(a.date) ||
            b.updatedAt.localeCompare(a.updatedAt),
        ),
    [db.customTrackingEntries, filter, projectId],
  );
  const definitionFor = (id: string) =>
    definitions.find((row) => row.id === id);
  const historyCount = (id: string) =>
    db.customTrackingEntries.filter((row) => row.definitionId === id).length;

  return (
    <>
      <PageHeading
        title={metricId ? (definitions.find((row) => row.id === metricId)?.name ?? "Custom metric") : "Manage Tracking Metrics"}
        description={metricId ? "Enter and view this site's recorded values." : "Configure this site's workspace and record the additional metrics it needs."}
        action={
          <Button
            disabled={!activeDefinitions.length}
            onClick={() => setEntryEditor("new")}
          >
            <Plus size={16} /> Add entry
          </Button>
        }
      />

      {isAdmin && !metricId && <TrackingWorkspaceSettings key={projectId} projectId={projectId} onNewMetric={() => setDefinitionEditor("new")} />}

      {!activeDefinitions.length && (
        <div className="info-note tracking-empty-note">
          <p>
            {metricId
              ? "This metric is unavailable for new entries on this site. Any recorded values are kept below."
              : isAdmin
                ? "Add an active tracking definition before recording values."
                : "A Super Admin has not added any active custom tracking parameters for this site yet."}
          </p>
        </div>
      )}

      {isAdmin && !metricId && (
        <section
          className="tracking-section"
          aria-labelledby="tracking-definitions-title"
        >
          <div className="section-heading tracking-section-heading">
            <div>
              <h2 id="tracking-definitions-title">Project definitions</h2>
              <p>
                Choose what this site records and which number totals appear on
                its dashboard.
              </p>
            </div>
            <Button
              variant="secondary"
              onClick={() => setDefinitionEditor("new")}
            >
              <Plus size={16} /> Add definition
            </Button>
          </div>
          <Table
            rows={definitions}
            empty="No custom tracking definitions yet."
            action={
              <Button onClick={() => setDefinitionEditor("new")}>
                Add definition
              </Button>
            }
            columns={[
              {
                title: "Definition",
                render: (row) => (
                  <div className="tracking-definition-cell">
                    <strong>{row.name}</strong>
                    {row.description && <small>{row.description}</small>}
                  </div>
                ),
              },
              {
                title: "Type",
                render: (row) => customTrackingTypeLabels[row.dataType],
              },
              { title: "Unit", render: (row) => row.unit || "—" },
              {
                title: "Dashboard",
                render: (row) =>
                  row.showOnDashboard ? "Sum shown" : "Not shown",
              },
              {
                title: "Entries",
                render: (row) => number(historyCount(row.id), 0),
              },
              { title: "Status", render: (row) => <Badge>{row.status}</Badge> },
              {
                title: "Actions",
                render: (row) => (
                  <div className="tracking-row-actions">
                    <RowActions
                      onEdit={() => setDefinitionEditor(row)}
                      onDelete={
                        !historyCount(row.id) && !db.trackingWorkspaces.some((settings) => settings.projectId === projectId && settings.customItems.some((item) => item.definitionId === row.id))
                          ? () => setDeleting(row)
                          : undefined
                      }
                    />
                    {!!historyCount(row.id) && row.status === "Active" && (
                      <Button
                        variant="secondary"
                        disabled={busyDefinitionId === row.id}
                        onClick={() => void (async () => {
                          if (busyDefinitionId) return;
                          setBusyDefinitionId(row.id);
                          try {
                            await saveOperationalRecord(
                              "customTrackingDefinitions",
                              {
                              ...row,
                              status: "Inactive",
                              showOnDashboard: false,
                              updatedAt: new Date().toISOString(),
                              },
                            );
                            toast.success(
                              "Tracking definition deactivated. Historical entries were kept.",
                            );
                          } catch (caught) {
                            toast.error(
                              caught instanceof Error
                                ? caught.message
                                : "Could not deactivate the definition.",
                            );
                          } finally {
                            setBusyDefinitionId("");
                          }
                        })()}
                      >
                        Deactivate
                      </Button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </section>
      )}

      <section
        className="tracking-section"
        aria-labelledby="tracking-history-title"
      >
        <div className="section-heading tracking-section-heading">
          <div>
            <h2 id="tracking-history-title">Recorded values</h2>
            <p>Project history. Use edit to correct a saved value or date.</p>
          </div>
          <select
            aria-label="Filter custom tracking history"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            disabled={!!metricId}
          >
            {!metricId && <option value="">All parameters</option>}
            {definitions.filter((row) => !metricId || row.id === metricId).map((row) => (
              <option value={row.id} key={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        </div>
        <Table
          key={filter}
          rows={entries}
          empty="No custom tracking values recorded yet."
          action={
            !!activeDefinitions.length && (
              <Button onClick={() => setEntryEditor("new")}>Add entry</Button>
            )
          }
          columns={[
            { title: "Date", render: (row) => displayDate(row.date) },
            {
              title: "Parameter",
              render: (row) =>
                definitionFor(row.definitionId)?.name ?? "Unknown parameter",
            },
            {
              title: "Value",
              render: (row) => {
                const definition = definitionFor(row.definitionId);
                return definition ? displayValue(row, definition) : row.value;
              },
            },
            {
              title: "Actions",
              render: (row) => (
                <RowActions onEdit={() => setEntryEditor(row)} />
              ),
            },
          ]}
        />
      </section>

      {definitionEditor && (
        <DefinitionForm
          key={definitionEditor === "new" ? "new" : definitionEditor.id}
          projectId={projectId}
          definition={definitionEditor === "new" ? undefined : definitionEditor}
          hasHistory={
            definitionEditor === "new"
              ? false
              : historyCount(definitionEditor.id) > 0
          }
          onClose={() => setDefinitionEditor(null)}
        />
      )}
      {entryEditor && (
        <EntryForm
          key={entryEditor === "new" ? "new" : entryEditor.id}
          projectId={projectId}
          entry={entryEditor === "new" ? undefined : entryEditor}
          definitions={
            entryEditor === "new"
              ? activeDefinitions
              : definitions.filter(
                  (row) =>
                    row.status === "Active" ||
                    row.id === entryEditor.definitionId,
                )
          }
          onClose={() => setEntryEditor(null)}
        />
      )}
      <Confirm
        open={!!deleting}
        onClose={() => setDeleting(null)}
        busy={!!busyDefinitionId}
        onConfirm={() => void (async () => {
          if (!deleting) return;
          setBusyDefinitionId(deleting.id);
          try {
            await deleteOperationalRecord(
              "customTrackingDefinitions",
              deleting.id,
            );
            toast.success("Unused tracking definition deleted.");
            setDeleting(null);
          } catch (caught) {
            toast.error(
              caught instanceof Error
                ? caught.message
                : "Could not delete the definition.",
            );
          } finally {
            setBusyDefinitionId("");
          }
        })()}
        title="Delete unused definition?"
        description="This definition has no recorded values. This action cannot be undone."
      />
    </>
  );
}
