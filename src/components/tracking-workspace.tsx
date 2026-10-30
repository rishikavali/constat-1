"use client";
import Link from "next/link";
import { useState } from "react";
import { Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import {
  loadTrackingDefaults,
  trackingWorkspaceSchema,
  trackingGroups,
  type SiteTrackingGroup,
  type TrackingWorkspace,
} from "@/lib/tracking-workspace";
import {
  trackingLayout,
  setMetricRemoved,
  restoreTrackingMetric,
  type ManagedMetric,
  type TrackingTarget,
  type TrackingDeletionPlan,
} from "@/lib/tracking-removal";
import type { CustomTrackingDefinition } from "@/lib/custom-tracking";
import { newId } from "@/lib/id";
import { useStore } from "./store";
import { Button, Confirm, Field, Modal, ModalDismiss } from "./ui";
import { DefaultMetricEditor } from "./default-metric-editor";
import { validateDefaultConfiguration, type DefaultMetricId } from "@/lib/default-tracking";

type Pending = {
  title: string;
  description: string;
  run: () => Promise<boolean>;
  destructive?: boolean;
  label: string;
};
export function TrackingWorkspaceSettings({
  projectId,
  onEditMetric,
}: {
  projectId: string;
  onEditMetric: (
    metric: CustomTrackingDefinition | "new",
    group: string,
  ) => void;
}) {
  const {
    db,
    role,
    saveOperationalRecord,
    previewTrackingDeletion,
    permanentlyDeleteTracking,
  } = useStore();
  const layout = trackingLayout(db, projectId),
    settings = layout.settings;
  const isAdmin = !useStore().readOnly && role === "Super Admin";
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [defaultEditor, setDefaultEditor] = useState<{ id: DefaultMetricId; settings: TrackingWorkspace } | null>(null);
  const [groupEditor, setGroupEditor] = useState<
    { group: SiteTrackingGroup | "new"; settings: TrackingWorkspace } | null
  >(null);
  async function save(next: TrackingWorkspace, message: string) {
    if (busy) return false;
    setBusy(true);
    setNotice("");
    try {
      validateDefaultConfiguration(db, projectId, next);
      await saveOperationalRecord("trackingWorkspaces", {
        ...next,
        updatedAt: new Date().toISOString(),
      });
      setNotice(message);
      return true;
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not update this site's metrics.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }
  function removeMetric(item: ManagedMetric) {
    setPending({
      title: `Remove ${item.label}?`,
      label: "Remove metric",
      description: `Remove ${item.label} from this site's sidebar and active Manage Metrics layout. Its records will be kept in Removed groups and metrics, where you can restore it.`,
      run: () =>
        save(
          setMetricRemoved(settings, item, true),
          `${item.label} removed. Its records were kept.`,
        ),
    });
  }
  function removeGroup(group: (typeof layout.groups)[number]) {
    const children = group.items
      .filter((item) => !item.hidden)
      .map((item) => item.label);
    setPending({
      title: `Remove ${group.name} group?`,
      label: "Remove group",
      description: `Remove this group and its ${children.length} active metrics${children.length ? ` (${children.join(", ")})` : ""} from this site's sidebar and active layout. The group, its metrics and their records will be kept together in Removed groups and metrics.`,
      run: () =>
        save(
          {
            ...settings,
            hiddenGroups: [...(settings.hiddenGroups ?? []), group.id],
          },
          `${group.name} group removed. Its metrics and records were kept.`,
        ),
    });
  }
  function defaults() {
    const changed = layout.groups
      .filter((group) => !group.custom)
      .flatMap((group) =>
        group.items
          .filter((item) => !item.definition && (group.hidden || item.hidden))
          .map((item) => item.label),
      );
    setPending({
      title: "Load defaults?",
      label: "Load defaults",
      description: `Restore the original default group and metric names, placements and visibility for this site${changed.length ? `, including ${changed.join(", ")}` : ""}. Deleted default templates will also be re-added with empty data. Active custom groups and metrics stay as they are. Removed custom items and all retained records stay in the bottom section. Additional fields and their recorded values will be kept. No records will be erased.`,
      run: () =>
        save(
          loadTrackingDefaults(settings),
          "Defaults restored. Removed custom items and retained records were kept.",
        ),
    });
  }
  async function askDelete(target: TrackingTarget) {
    if (busy) return;
    setBusy(true);
    try {
      const plan: TrackingDeletionPlan = await previewTrackingDeletion(
        projectId,
        target,
      );
      setPending({
        title: `Permanently delete ${plan.label}?`,
        label: "Permanently delete",
        destructive: true,
        description: `${plan.recordCount ? `${plan.recordCount} associated records or setup items will be erased.` : "No recorded data will be erased."} ${plan.details} Attached private photos will also be removed.`,
        run: async () => {
          setBusy(true);
          try {
            const cleaned = await permanentlyDeleteTracking(
              projectId,
              target,
              plan.signature,
            );
            setNotice(
              `${plan.label} permanently deleted.${cleaned ? "" : " Records were erased; photo cleanup is queued for retry."}`,
            );
            return true;
          } catch (error) {
            toast.error(
              error instanceof Error
                ? error.message
                : "Could not delete this item.",
            );
            return false;
          } finally {
            setBusy(false);
          }
        },
      });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not check this item's records.",
      );
    } finally {
      setBusy(false);
    }
  }
  const archiveActions = (
    target: TrackingTarget,
    label: string,
    restore: () => void,
  ) =>
    isAdmin && (
      <div className="tracking-item-actions">
        <button
          type="button"
          className="tracking-remove"
          disabled={busy}
          aria-label={`Restore ${label}`}
          onClick={restore}
        >
          Restore
        </button>
        <button
          type="button"
          className="tracking-remove tracking-delete"
          disabled={busy}
          aria-label={`Permanently delete ${label}`}
          onClick={() => void askDelete(target)}
        >
          Permanently delete
        </button>
      </div>
    );
  const removedMetric = (item: ManagedMetric, nested = false) => (
    <li key={item.id}>
      <div className="tracking-item-label">
        <Link href={item.href}>{item.label}</Link>
        <small>
          {nested
            ? "Records kept"
            : `${layout.groups.find((group) => group.id === item.group)?.name ?? "Site Operations"} · records kept`}
        </small>
      </div>
      {archiveActions(
        { kind: "metric", id: item.id },
        item.label,
        () =>
          void save(
            restoreTrackingMetric(db, projectId, item),
            `${item.label} restored to the active layout and sidebar.`,
          ),
      )}
    </li>
  );
  return (
    <section
      className="tracking-section"
      aria-labelledby="workspace-tracking-title"
    >
      <div className="section-heading tracking-section-heading">
        <div>
          <h2 id="workspace-tracking-title">Tracking groups</h2>
          <p>
            Create groups and add their metrics. Removed items and their records
            are kept in the section below.
          </p>
        </div>
        {isAdmin && (
          <div className="tracking-workspace-actions">
            <Button variant="secondary" disabled={busy} onClick={defaults}>
              <RotateCcw size={16} /> Load defaults
            </Button>
            <Button disabled={busy} onClick={() => setGroupEditor({ group: "new", settings })}>
              <Plus size={16} /> Add tracking group
            </Button>
          </div>
        )}
      </div>
      {!isAdmin && (
        <p className="info-note">
          A Super Admin can configure this site’s metrics.
        </p>
      )}
      <div className="tracking-workspace-groups" aria-busy={busy}>
        {layout.active.map((group) => {
          const items = group.items.filter((item) => !item.hidden && item.id !== "work");
          return (
            <section
              key={group.id}
              className="tracking-workspace-group"
              aria-label={`${group.name} tracking items`}
            >
              <div className="tracking-group-heading">
                <div>
                  <h3>{group.name}</h3>
                  {group.description && <p>{group.description}</p>}
                </div>
                {isAdmin && (
                  <div className="tracking-group-actions">
                    {(
                      <button
                        type="button"
                        className="tracking-remove"
                        disabled={busy}
                        aria-label={`Configure ${group.name} group`}
                        onClick={() => setGroupEditor({ group, settings })}
                      >
                        Configure group
                      </button>
                    )}
                    <button
                      type="button"
                      className="tracking-remove"
                      disabled={busy}
                      aria-label={`Remove ${group.name} group`}
                      onClick={() => removeGroup(group)}
                    >
                      Remove group
                    </button>
                  </div>
                )}
              </div>
              <ul>
                {items.map((item) => (
                  <li key={item.id}>
                    <div className="tracking-item-label">
                      <Link href={item.href}>{item.label}</Link>
                      {item.definition?.status === "Inactive" && (
                        <small>Inactive · history available</small>
                      )}
                    </div>
                    {isAdmin && (
                      <div className="tracking-item-actions">
                        {(
                          <button
                            type="button"
                            className="tracking-remove"
                            disabled={busy}
                            aria-label={`Configure ${item.label}`}
                            onClick={() =>
                              item.definition ? onEditMetric(item.definition, group.id) : setDefaultEditor({ id: item.id as DefaultMetricId, settings })
                            }
                          >
                            Configure
                          </button>
                        )}
                        <button
                          type="button"
                          className="tracking-remove"
                          disabled={busy}
                          aria-label={`Remove ${item.label}`}
                          onClick={() => removeMetric(item)}
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {!items.length && (
                <p className="tracking-workspace-empty">
                  {group.id === "Daily Work" ? "No work activities yet. Add a work activity to start recording this site's work." : "No active metrics. Add a metric or restore one below."}
                </p>
              )}
              {isAdmin && (
                <Button
                  variant="secondary"
                  className="tracking-group-add"
                  disabled={busy}
                  aria-label={group.id === "Daily Work" ? "Add work activity" : `Add metric to ${group.name}`}
                  onClick={() => onEditMetric("new", group.id)}
                >
                  <Plus size={15} /> {group.id === "Daily Work" ? "Add work activity" : "Add metric"}
                </Button>
              )}
              {group.id === "Daily Work" && <p className="hint"><Link href="/work-activities">Work activities & earlier records</Link></p>}
            </section>
          );
        })}
      </div>
      {!layout.active.length && (
        <p className="tracking-workspace-empty">
          No active groups. Add a group, restore one below, or load defaults.
        </p>
      )}
      <details className="tracking-removed">
        <summary>
          Removed groups and metrics{" "}
          <span>
            {layout.removedGroups.length + layout.removedMetrics.length}
          </span>
        </summary>
        {!layout.removedGroups.length && !layout.removedMetrics.length && (
          <p className="tracking-workspace-empty">No removed items.</p>
        )}
        {layout.removedGroups.map((group) => (
          <section
            className="tracking-removed-group"
            key={group.id}
            aria-label={`Removed ${group.name} group`}
          >
            <div className="tracking-removed-heading">
              <h3>{group.name}</h3>
              {archiveActions(
                { kind: "group", id: group.id },
                `${group.name} group`,
                () =>
                  void save(
                    {
                      ...settings,
                      hiddenGroups: (settings.hiddenGroups ?? []).filter(
                        (id) => id !== group.id,
                      ),
                    },
                    `${group.name} group restored. Individually removed metrics stay below.`,
                  ),
              )}
            </div>
            <ul>{group.items.map((item) => removedMetric(item, true))}</ul>
          </section>
        ))}
        {!!layout.removedMetrics.length && (
          <ul className="tracking-removed-metrics">
            {layout.removedMetrics.map((item) => removedMetric(item))}
          </ul>
        )}
      </details>
      {pending && (
        <Confirm
          open
          onClose={() => {
            if (!busy) setPending(null);
          }}
          title={pending.title}
          description={pending.description}
          busy={busy}
          confirmLabel={pending.label}
          busyLabel="Working…"
          variant={pending.destructive ? "danger" : "primary"}
          onConfirm={() =>
            void pending.run().then((done) => {
              if (done) setPending(null);
            })
          }
        />
      )}
      {isAdmin && groupEditor && (
        <TrackingGroupForm
          group={groupEditor.group === "new" ? undefined : groupEditor.group}
          onClose={() => setGroupEditor(null)}
          onSave={async (group) => {
            if (
              groupEditor.settings.groups
                ?.find((old) => old.id === group.id)
                ?.name.trim()
                .toLowerCase() !== group.name.trim().toLowerCase() &&
              layout.groups.some(
                (existing) =>
                  existing.id !== group.id &&
                  existing.name.trim().toLowerCase() ===
                    group.name.trim().toLowerCase(),
              )
            )
              throw new Error("Choose a unique tracking group name.");
            const parsed = trackingWorkspaceSchema.safeParse({
              ...groupEditor.settings,
              ...(trackingGroups.some(id=>id===group.id) ? {defaultGroupOverrides:[...(groupEditor.settings.defaultGroupOverrides ?? []).filter(row=>row.id!==group.id),group]} : {groups: [
                ...(groupEditor.settings.groups ?? []).filter((row) => row.id !== group.id),
                group,
              ]}),
            });
            if (!parsed.success)
              throw new Error(
                parsed.error.issues[0]?.message ?? "Check the group details.",
              );
            if (await save(parsed.data, `${group.name} group saved.`))
              setGroupEditor(null);
          }}
        />
      )}
      {isAdmin && defaultEditor && <DefaultMetricEditor key={`${projectId}:${defaultEditor.id}`} id={defaultEditor.id} projectId={projectId} settings={defaultEditor.settings} onClose={()=>setDefaultEditor(null)} onSave={async config=>{
        const next=trackingWorkspaceSchema.parse({...defaultEditor.settings,defaultMetricOverrides:[...(defaultEditor.settings.defaultMetricOverrides??[]).filter(row=>row.id!==config.id),config]});
        if(!await save(next,`${config.name} configured.`))throw new Error("The configuration was not saved. Check the error and try again.");
      }}/>}
      <p className="tracking-workspace-notice" role="status">
        {notice ||
          "Dashboard and Settings are always available. Permanent deletion cannot be undone."}
      </p>
    </section>
  );
}

function TrackingGroupForm({
  group,
  onSave,
  onClose,
}: {
  group?: SiteTrackingGroup;
  onSave: (group: SiteTrackingGroup) => Promise<void>;
  onClose: () => void;
}) {
  const [id] = useState(() => group?.id ?? newId());
  const [name, setName] = useState(group?.name ?? "");
  const [description, setDescription] = useState(group?.description ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await onSave({ id, name: name.trim(), description: description.trim() });
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save the group.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={group ? "Configure tracking group" : "Add tracking group"}
      description="A group is a collapsible sidebar heading. Add its metrics after saving."
    >
      <form onSubmit={submit}>
        <fieldset disabled={saving} className="metric-form-fields">
          <Field label="Group name" required>
            <input
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Blasting"
            />
          </Field>
          <Field label="Description">
            <textarea
              rows={2}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional guidance for this group"
            />
          </Field>
        </fieldset>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <ModalDismiss><Button type="button" variant="secondary" disabled={saving}>
            Cancel
          </Button></ModalDismiss>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : group ? "Save group" : "Create group"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
