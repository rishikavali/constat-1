"use client";

import Link from "next/link";
import { useState } from "react";
import { Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import {
  loadTrackingDefaults,
  siteTrackingWorkspace,
  workspaceTrackingGroups,
  trackingWorkspaceSchema,
  type SiteTrackingGroup,
  trackingItems,
  type TrackingWorkspace,
} from "@/lib/tracking-workspace";
import type { CustomTrackingDefinition } from "@/lib/custom-tracking";
import { useStore } from "./store";
import { newId } from "@/lib/id";
import { Button, Field, Modal } from "./ui";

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
  const { db, role, saveOperationalRecord } = useStore();
  const isAdmin = role === "Super Admin";
  const settings = siteTrackingWorkspace(db, projectId);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [groupEditor, setGroupEditor] = useState<
    SiteTrackingGroup | "new" | null
  >(null);
  async function save(next: TrackingWorkspace, message: string) {
    if (busy) return false;
    setBusy(true);
    setNotice("");
    try {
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
          : "Could not update this site's tracking items.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="tracking-section"
      aria-labelledby="workspace-tracking-title"
    >
      <div className="section-heading tracking-section-heading">
        <div>
          <h2 id="workspace-tracking-title">Tracking groups</h2>
          <p>
            Create a group, then add metrics inside it. Removing a group or
            metric hides it from the sidebar and keeps its records.
          </p>
        </div>
        {isAdmin && (
          <div className="tracking-workspace-actions">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() =>
                void save(
                  loadTrackingDefaults(settings),
                  "Default items restored. Your metrics and records were kept.",
                )
              }
            >
              <RotateCcw size={16} /> Load defaults
            </Button>
            <Button disabled={busy} onClick={() => setGroupEditor("new")}>
              <Plus size={16} /> Add tracking group
            </Button>
          </div>
        )}
      </div>
      {!isAdmin && (
        <p className="info-note">
          A Super Admin can configure this site&apos;s sidebar metrics.
        </p>
      )}
      <div className="tracking-workspace-groups" aria-busy={busy}>
        {workspaceTrackingGroups(settings).map((group) => {
          const items = [
            ...trackingItems
              .filter((item) => item.group === group.id)
              .map((item) => ({
                ...item,
                hidden: settings.hiddenItems.includes(item.id),
                definition: undefined as CustomTrackingDefinition | undefined,
              })),
            ...db.customTrackingDefinitions
              .filter((row) => row.projectId === projectId)
              .flatMap((definition) => {
                const placement = settings.customItems.find(
                  (row) => row.definitionId === definition.id,
                );
                if ((placement?.group ?? "Site Operations") !== group.id)
                  return [];
                return [
                  {
                    id: `custom:${definition.id}`,
                    label: definition.name,
                    group: group.id,
                    href: `/custom-tracking/${encodeURIComponent(definition.id)}`,
                    hidden: !placement || !!placement.hidden,
                    definition,
                  },
                ];
              }),
          ];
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
                  {group.hidden && (
                    <small>Group hidden · metrics and records kept</small>
                  )}
                </div>
                {isAdmin && (
                  <div className="tracking-group-actions">
                    {group.custom && (
                      <button
                        type="button"
                        className="tracking-remove"
                        disabled={busy}
                        aria-label={`Configure ${group.name} group`}
                        onClick={() => setGroupEditor(group)}
                      >
                        Configure group
                      </button>
                    )}
                    <button
                      type="button"
                      className="tracking-remove"
                      disabled={busy}
                      aria-label={`${group.hidden ? "Restore" : "Remove"} ${group.name} group`}
                      onClick={() =>
                        void save(
                          {
                            ...settings,
                            hiddenGroups: group.hidden
                              ? (settings.hiddenGroups ?? []).filter(
                                  (id) => id !== group.id,
                                )
                              : [...(settings.hiddenGroups ?? []), group.id],
                          },
                          `${group.name} ${group.hidden ? "restored" : "hidden; its metrics and records were kept"}.`,
                        )
                      }
                    >
                      {group.hidden ? "Restore group" : "Remove group"}
                    </button>
                  </div>
                )}
              </div>
              <ul>
                {items.map((item) => (
                  <li
                    key={item.id}
                    className={item.hidden ? "tracking-item-hidden" : undefined}
                  >
                    <div className="tracking-item-label">
                      <Link href={item.href}>{item.label}</Link>
                      {item.hidden && (
                        <small>Hidden from sidebar · records kept</small>
                      )}
                      {item.definition?.status === "Inactive" && (
                        <small>Inactive · history available</small>
                      )}
                    </div>
                    {isAdmin && (
                      <div className="tracking-item-actions">
                        {item.definition && (
                          <button
                            className="tracking-remove"
                            type="button"
                            disabled={busy}
                            aria-label={`Configure ${item.label}`}
                            onClick={() =>
                              onEditMetric(item.definition!, group.id)
                            }
                          >
                            Configure
                          </button>
                        )}
                        <button
                          className="tracking-remove"
                          type="button"
                          disabled={busy}
                          aria-label={`${item.hidden ? "Restore" : "Remove"} ${item.label} ${item.hidden ? "to" : "from"} this site's sidebar`}
                          onClick={() => {
                            const next = item.definition
                              ? {
                                  ...settings,
                                  customItems: [
                                    ...settings.customItems.filter(
                                      (row) =>
                                        row.definitionId !==
                                        item.definition!.id,
                                    ),
                                    {
                                      definitionId: item.definition.id,
                                      group: group.id,
                                      hidden: !item.hidden,
                                    },
                                  ],
                                }
                              : {
                                  ...settings,
                                  hiddenItems: item.hidden
                                    ? settings.hiddenItems.filter(
                                        (id) => id !== item.id,
                                      )
                                    : [
                                        ...settings.hiddenItems,
                                        item.id as TrackingWorkspace["hiddenItems"][number],
                                      ],
                                };
                            void save(
                              next,
                              `${item.label} ${item.hidden ? "restored to the sidebar" : "hidden; its records were kept"}.`,
                            );
                          }}
                        >
                          {item.hidden ? "Restore" : "Remove"}
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              {!items.length && (
                <p className="tracking-workspace-empty">
                  No metrics yet. Add the first metric to this group.
                </p>
              )}
              {isAdmin && (
                <Button
                  variant="secondary"
                  className="tracking-group-add"
                  disabled={busy || group.hidden}
                  aria-label={`Add metric to ${group.name}`}
                  onClick={() => onEditMetric("new", group.id)}
                >
                  <Plus size={15} /> Add metric
                </Button>
              )}
            </section>
          );
        })}
      </div>
      {isAdmin && groupEditor && (
        <TrackingGroupForm
          group={groupEditor === "new" ? undefined : groupEditor}
          onClose={() => setGroupEditor(null)}
          onSave={async (group) => {
            const next = {
              ...settings,
              groups: [
                ...(settings.groups ?? []).filter((row) => row.id !== group.id),
                group,
              ],
            };
            const parsed = trackingWorkspaceSchema.safeParse(next);
            if (!parsed.success)
              throw new Error(
                parsed.error.issues[0]?.message ?? "Check the group details.",
              );
            if (await save(parsed.data, `${group.name} group saved.`))
              setGroupEditor(null);
          }}
        />
      )}
      <p className="tracking-workspace-notice" role="status">
        {notice ||
          "Dashboard and Site Settings are always available. Load defaults restores the original items without changing your metrics or records."}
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
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : group ? "Save group" : "Create group"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
