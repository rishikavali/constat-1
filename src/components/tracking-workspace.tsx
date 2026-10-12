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
  type TrackingWorkspace,
} from "@/lib/tracking-workspace";
import type { CustomTrackingDefinition } from "@/lib/custom-tracking";
import { useStore } from "./store";
import { Button } from "./ui";

export function TrackingWorkspaceSettings({
  projectId,
  onEditMetric,
}: {
  projectId: string;
  onEditMetric: (metric: CustomTrackingDefinition | "new") => void;
}) {
  const { db, role, saveOperationalRecord } = useStore();
  const isAdmin = role === "Super Admin";
  const settings = siteTrackingWorkspace(db, projectId);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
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
          <h2 id="workspace-tracking-title">Sidebar metrics</h2>
          <p>
            Add and configure the tracking your site needs. Removing an item
            hides it from the sidebar and keeps its records for restoration.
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
            <Button disabled={busy} onClick={() => onEditMetric("new")}>
              <Plus size={16} /> Add tracking metric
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
        {trackingGroups.map((group) => {
          const items = [
            ...trackingItems
              .filter((item) => item.group === group)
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
                if ((placement?.group ?? "Site Operations") !== group)
                  return [];
                return [
                  {
                    id: `custom:${definition.id}`,
                    label: definition.name,
                    group,
                    href: `/custom-tracking/${encodeURIComponent(definition.id)}`,
                    hidden: !placement || !!placement.hidden,
                    definition,
                  },
                ];
              }),
          ];
          return (
            <section
              key={group}
              className="tracking-workspace-group"
              aria-label={`${group} tracking items`}
            >
              <h3>{group}</h3>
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
                            onClick={() => onEditMetric(item.definition!)}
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
                                      group,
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
            </section>
          );
        })}
      </div>
      <p className="tracking-workspace-notice" role="status">
        {notice ||
          "Dashboard and Site Settings are always available. Load defaults restores the original items without changing your metrics or records."}
      </p>
    </section>
  );
}
