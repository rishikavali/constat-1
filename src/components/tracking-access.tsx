"use client";
import { useContext, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { emptyDatabase } from "@/lib/models";
import {
  customDefinitionFromRow,
  trackingWorkspaceFromRow,
} from "@/lib/supabase/operations";
import {
  siteTrackingWorkspace,
  workspaceTrackingGroups,
  workspaceTrackingItems,
} from "@/lib/tracking-workspace";
import { pathTrackingMetric, toggleTrackingGroup } from "@/lib/tracking-access";
import { useStore } from "./store";
import { Button, Modal } from "./ui";
import { SiteReadOnlyContext } from "./site-read-only";

type Group = {
  id: string;
  name: string;
  items: { id: string; label: string }[];
};
function GroupCheckbox({
  group,
  selected,
  disabled,
  onChange,
}: {
  group: Group;
  selected: string[];
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const count = group.items.filter((item) => selected.includes(item.id)).length;
  useEffect(() => {
    if (ref.current)
      ref.current.indeterminate = count > 0 && count < group.items.length;
  }, [count, group.items.length]);
  return (
    <label>
      <input
        ref={ref}
        type="checkbox"
        checked={count === group.items.length}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {group.name}
    </label>
  );
}

export function TrackingAccessEditor({
  projectId,
  profileId,
  employeeName,
  projectName,
  onClose,
}: {
  projectId: string;
  profileId: string;
  employeeName: string;
  projectName: string;
  onClose: () => void;
}) {
  const {
    supabase,
    selection,
    refreshWorkspace,
    mode,
    db: localDb,
    memberships,
    auth,
  } = useStore();
  const demoDb = mode === "demo" ? localDb : null;
  const demoMemberships = mode === "demo" ? memberships : null;
  const [groups, setGroups] = useState<Group[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [assignmentId, setAssignmentId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    async function load() {
      setAssignmentId("");
      setError("");
      try {
        if (demoDb && demoMemberships) {
          const assignment = demoMemberships.find(
            (m) =>
              m.userId === profileId &&
              m.projectId === projectId &&
              m.status === "active",
          );
          if (!assignment)
            throw new Error("This Employee no longer has access to this site.");
          const items = workspaceTrackingItems(demoDb, projectId);
          setGroups(
            workspaceTrackingGroups(siteTrackingWorkspace(demoDb, projectId))
              .filter((g) => !g.hidden)
              .map((g) => ({
                id: g.id,
                name: g.name,
                items: items.filter((item) => item.group === g.id),
              }))
              .filter((g) => g.items.length),
          );
          setSelected(assignment.trackingMetricIds ?? []);
          setAssignmentId(assignment.id);
          return;
        }
        const [assignment, settings, definitions] = await Promise.all([
          supabase
            .from("project_memberships")
            .select("id,tracking_metric_ids,status")
            .eq("organization_id", selection.companyId)
            .eq("project_id", projectId)
            .eq("profile_id", profileId)
            .single(),
          supabase
            .from("project_tracking_workspaces")
            .select("*")
            .eq("organization_id", selection.companyId)
            .eq("project_id", projectId)
            .maybeSingle(),
          supabase
            .from("custom_tracking_definitions")
            .select("*")
            .eq("organization_id", selection.companyId)
            .eq("project_id", projectId),
        ]);
        if (
          assignment.error ||
          settings.error ||
          definitions.error ||
          assignment.data?.status !== "active"
        )
          throw new Error(
            "Tracking access could not be loaded. Confirm the Employee still has access to this site.",
          );
        if (!current) return;
        const db = emptyDatabase();
        db.trackingWorkspaces = settings.data
          ? [trackingWorkspaceFromRow(settings.data)]
          : [];
        db.customTrackingDefinitions = (definitions.data ?? []).map(
          customDefinitionFromRow,
        );
        const items = workspaceTrackingItems(db, projectId);
        setGroups(
          workspaceTrackingGroups(siteTrackingWorkspace(db, projectId))
            .filter((g) => !g.hidden)
            .map((g) => ({
              id: g.id,
              name: g.name,
              items: items.filter((item) => item.group === g.id),
            }))
            .filter((g) => g.items.length),
        );
        setSelected(assignment.data.tracking_metric_ids);
        setAssignmentId(assignment.data.id);
      } catch (e) {
        if (current)
          setError(
            e instanceof Error
              ? e.message
              : "Tracking access could not be loaded.",
          );
      }
    }
    void load();
    return () => {
      current = false;
    };
  }, [
    supabase,
    selection.companyId,
    projectId,
    profileId,
    retry,
    demoDb,
    demoMemberships,
  ]);
  return (
    <Modal
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      title="Tracking access"
      description={`${employeeName} · ${projectName}`}
    >
      <p>
        Select the metrics this Employee can enter and update. No selection
        means read-only access. New metrics need explicit permission. Historical
        viewing and existing admin-only and deletion rules stay unchanged.
      </p>
      {!assignmentId && !error && <p role="status">Loading tracking access…</p>}
      {error && (
        <p role="alert" className="error-message">
          {error}{" "}
          {!assignmentId && (
            <Button variant="secondary" onClick={() => setRetry((n) => n + 1)}>
              Retry
            </Button>
          )}
        </p>
      )}
      <div className="tracking-access-groups">
        {groups.map((group) => (
          <fieldset key={group.id} disabled={busy || !assignmentId}>
            <legend>
              <GroupCheckbox
                group={group}
                selected={selected}
                disabled={busy || !assignmentId}
                onChange={(checked) =>
                  setSelected((ids) =>
                    toggleTrackingGroup(
                      ids,
                      group.items.map((item) => item.id),
                      checked,
                    ),
                  )
                }
              />
            </legend>
            <div className="site-checkboxes cloud-access-checkboxes">
              {group.items.map((item) => (
                <label key={item.id}>
                  <input
                    type="checkbox"
                    checked={selected.includes(item.id)}
                    onChange={(e) =>
                      setSelected((ids) =>
                        toggleTrackingGroup(ids, [item.id], e.target.checked),
                      )
                    }
                  />
                  {item.label}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
      {assignmentId && !groups.length && (
        <p>No tracking metrics are currently enabled for this site.</p>
      )}
      <p className="hint">
        Assignments for hidden metrics are retained. Hiding or moving a metric
        does not change its saved permission.
      </p>
      <div className="form-actions">
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={busy || !assignmentId}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              if (mode === "demo")
                auth.setTrackingAccess(profileId, projectId, selected);
              else {
                const result = await supabase
                  .from("project_memberships")
                  .update({ tracking_metric_ids: selected })
                  .eq("id", assignmentId)
                  .eq("organization_id", selection.companyId)
                  .eq("project_id", projectId)
                  .eq("profile_id", profileId)
                  .eq("status", "active")
                  .select("id")
                  .single();
                if (result.error) throw new Error(result.error.message);
                await refreshWorkspace();
              }
              toast.success("Tracking access saved.");
              onClose();
            } catch (e) {
              setError(
                e instanceof Error
                  ? e.message
                  : "Tracking access could not be saved.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Saving…" : "Save tracking access"}
        </Button>
      </div>
    </Modal>
  );
}

export function TrackingEntryGate({
  path,
  children,
}: {
  path: string;
  children: React.ReactNode;
}) {
  const { trackingMetricIds } = useStore();
  const inherited = useContext(SiteReadOnlyContext);
  const metric = pathTrackingMetric(path);
  const denied =
    trackingMetricIds !== null &&
    metric !== null &&
    !trackingMetricIds.includes(metric);
  return (
    <SiteReadOnlyContext.Provider value={inherited || denied}>
      {denied && (
        <p className="info-note" role="status">
          You can view this metric’s history. Ask your company Super Admin for
          tracking entry access.
        </p>
      )}
      {children}
    </SiteReadOnlyContext.Provider>
  );
}
