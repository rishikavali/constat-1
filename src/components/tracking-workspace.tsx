"use client";

import Link from "next/link";
import { useState } from "react";
import { Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import {
  loadTrackingDefaults,
  siteTrackingWorkspace,
  trackingGroups,
  trackingItems,
  workspaceTrackingItems,
  type TrackingWorkspace,
} from "@/lib/tracking-workspace";
import { useStore } from "./store";
import { Button } from "./ui";

export function TrackingWorkspaceSettings({
  projectId,
  onNewMetric,
}: {
  projectId: string;
  onNewMetric: () => void;
}) {
  const { db, saveOperationalRecord } = useStore();
  const settings = siteTrackingWorkspace(db, projectId);
  const current = workspaceTrackingItems(db, projectId);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const availableCustom = db.customTrackingDefinitions.filter(
    (row) =>
      row.projectId === projectId &&
      row.status === "Active" &&
      !settings.customItems.some((item) => item.definitionId === row.id),
  );
  async function save(next: TrackingWorkspace, message: string) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      await saveOperationalRecord("trackingWorkspaces", {
        ...next,
        updatedAt: new Date().toISOString(),
      });
      setNotice(message);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not update this site's tracking items.",
      );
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
          <h2 id="workspace-tracking-title">Site workspace tracking</h2>
          <p>
            Choose the items in this site&apos;s sidebar. Removing an item hides
            its link; existing records are kept.
          </p>
        </div>
        <div className="tracking-workspace-actions">
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() =>
              void save(
                loadTrackingDefaults(settings),
                "Default items restored. Custom metrics and records were kept.",
              )
            }
          >
            <RotateCcw size={16} /> Load defaults
          </Button>
          <Button variant="secondary" disabled={busy} onClick={onNewMetric}>
            <Plus size={16} /> New custom metric
          </Button>
        </div>
      </div>
      <div className="tracking-workspace-groups" aria-busy={busy}>
        {trackingGroups.map((group) => {
          const selected = current.filter((item) => item.group === group);
          const available = [
            ...trackingItems.filter(
              (item) =>
                item.group === group && settings.hiddenItems.includes(item.id),
            ),
            ...availableCustom.map((row) => ({
              id: `custom:${row.id}`,
              label: `${row.name} (custom metric)`,
            })),
          ];
          const choice = available.some((item) => item.id === choices[group])
            ? choices[group]
            : (available[0]?.id ?? "");
          return (
            <section
              key={group}
              className="tracking-workspace-group"
              aria-label={`${group} tracking items`}
            >
              <h3>{group}</h3>
              <ul>
                {selected.map((item) => (
                  <li key={item.id}>
                    <Link href={item.href}>{item.label}</Link>
                    <button
                      type="button"
                      className="tracking-remove"
                      disabled={busy}
                      aria-label={`Remove ${item.label} from this site's workspace`}
                      onClick={() => {
                        const next = item.id.startsWith("custom:")
                          ? {
                              ...settings,
                              customItems: settings.customItems.filter(
                                (row) =>
                                  `custom:${row.definitionId}` !== item.id,
                              ),
                            }
                          : {
                              ...settings,
                              hiddenItems: [
                                ...settings.hiddenItems,
                                item.id as TrackingWorkspace["hiddenItems"][number],
                              ],
                            };
                        void save(
                          next,
                          `${item.label} hidden. Its records were kept.`,
                        );
                      }}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
              {!selected.length && (
                <p className="tracking-workspace-empty">
                  No items selected in this group.
                </p>
              )}
              {!!available.length && (
                <div className="tracking-workspace-add">
                  <select
                    aria-label={`Available ${group} tracking items`}
                    value={choice}
                    disabled={busy}
                    onChange={(event) =>
                      setChoices({ ...choices, [group]: event.target.value })
                    }
                  >
                    {available.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                  <Button
                    variant="secondary"
                    disabled={busy || !choice}
                    aria-label={`Add selected item to ${group}`}
                    onClick={() => {
                      const next = choice.startsWith("custom:")
                        ? {
                            ...settings,
                            customItems: [
                              ...settings.customItems,
                              { definitionId: choice.slice(7), group },
                            ],
                          }
                        : {
                            ...settings,
                            hiddenItems: settings.hiddenItems.filter(
                              (id) => id !== choice,
                            ),
                          };
                      void save(
                        next,
                        "Tracking item added to this site's workspace.",
                      );
                    }}
                  >
                    <Plus size={15} /> Add
                  </Button>
                </div>
              )}
            </section>
          );
        })}
      </div>
      <p className="tracking-workspace-notice" role="status">
        {notice ||
          "Dashboard and Site Settings are always available. Defaults restore the standard items and preserve custom selections."}
      </p>
    </section>
  );
}
