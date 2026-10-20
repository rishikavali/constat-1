"use client";
import { SmartSelect } from "./smart-select";
import { useContext, useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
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
import { Button, Field, Modal } from "./ui";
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
    <label className="tracking-access-select-group">
      <input
        ref={ref}
        type="checkbox"
        aria-label={`Select all ${group.name} metrics`}
        checked={count === group.items.length}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

function TrackingAccessGroup({
  group,
  selected,
  disabled,
  onChange,
}: {
  group: Group;
  selected: string[];
  disabled: boolean;
  onChange: (ids: string[], checked: boolean) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const count = group.items.filter((item) => selected.includes(item.id)).length;
  return (
    <div className="tracking-access-group">
      <div className="tracking-access-group-heading">
        <GroupCheckbox
          group={group}
          selected={selected}
          disabled={disabled}
          onChange={(checked) =>
            onChange(
              group.items.map((item) => item.id),
              checked,
            )
          }
        />
        <button
          type="button"
          className="tracking-access-toggle"
          id={`${id}-toggle`}
          aria-expanded={expanded}
          aria-controls={`${id}-metrics`}
          onClick={() => setExpanded((open) => !open)}
        >
          <span>{group.name}</span>
          <small>
            {count}/{group.items.length} selected
          </small>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      </div>
      <div
        id={`${id}-metrics`}
        role="group"
        aria-labelledby={`${id}-toggle`}
        aria-hidden={!expanded}
        inert={!expanded}
        className={`tracking-access-panel${expanded ? " is-expanded" : ""}`}
      >
        <div className="tracking-access-clip">
          <div className="tracking-access-items">
            {group.items.map((item) => (
              <label key={item.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(item.id)}
                  disabled={disabled}
                  onChange={(event) => onChange([item.id], event.target.checked)}
                />
                {item.label}
              </label>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export type AccessSite = { id: string; name: string; completed?: boolean };

export function TrackingAccessEditor({
  companyId,
  profileId,
  employeeName,
  projects,
  onClose,
}: {
  companyId: string;
  profileId: string;
  employeeName: string;
  projects: AccessSite[];
  onClose: () => void;
}) {
  const [siteId, setSiteId] = useState(projects[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const project = projects.find((site) => site.id === siteId) ?? projects[0];
  return (
    <Modal
      open
      title="Tracking access"
      className={`tracking-access-modal${project ? " has-site" : ""}`}
      description={employeeName}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className="tracking-access-site">
        <Field label="Site">
          <SmartSelect
            searchable={projects.length > 4}
            value={project?.id ?? ""}
            disabled={busy || !projects.length}
            onChange={(event) => setSiteId(event.target.value)}
          >
            {!projects.length && <option value="">No assigned sites</option>}
            {projects.map((site) => (
              <option key={site.id} value={site.id}>
                {site.name}
                {site.completed ? " (completed)" : ""}
              </option>
            ))}
          </SmartSelect>
        </Field>
        <p className="hint">
          Save before switching sites; unsaved changes are discarded. Your
          workspace site stays unchanged.
        </p>
      </div>
      {project ? (
        <SiteTrackingAccessForm
          key={`${companyId}:${profileId}:${project.id}`}
          companyId={companyId}
          projectId={project.id}
          profileId={profileId}
          readOnly={Boolean(project.completed)}
          busy={busy}
          setBusy={setBusy}
          onClose={onClose}
        />
      ) : (
        <>
          <p>
            Assign a site through Project access first. New assignments have no
            tracking entry permissions.
          </p>
          <div className="form-actions">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}

function SiteTrackingAccessForm({
  companyId,
  projectId,
  profileId,
  readOnly,
  busy,
  setBusy,
  onClose,
}: {
  companyId: string;
  projectId: string;
  profileId: string;
  readOnly: boolean;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onClose: () => void;
}) {
  const {
    supabase,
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
            .eq("organization_id", companyId)
            .eq("project_id", projectId)
            .eq("profile_id", profileId)
            .single(),
          supabase
            .from("project_tracking_workspaces")
            .select("*")
            .eq("organization_id", companyId)
            .eq("project_id", projectId)
            .maybeSingle(),
          supabase
            .from("custom_tracking_definitions")
            .select("*")
            .eq("organization_id", companyId)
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
    companyId,
    projectId,
    profileId,
    retry,
    demoDb,
    demoMemberships,
  ]);
  return (
    <>
      <div className="tracking-access-body">
        <p className="hint">
          Select metrics this Employee can enter and update on this site.
          Unselected and new metrics remain read-only.
        </p>
        {readOnly && (
          <p className="info-note">
            This site is completed. Historical viewing remains available;
            tracking entry permissions cannot be changed while it is read-only.
          </p>
        )}
        {!assignmentId && !error && (
          <p role="status">Loading tracking access…</p>
        )}
        {error && (
          <p role="alert" className="error-message">
            {error}{" "}
            {!assignmentId && (
              <Button
                variant="secondary"
                onClick={() => setRetry((n) => n + 1)}
              >
                Retry
              </Button>
            )}
          </p>
        )}
        <div className="tracking-access-groups">
          {groups.map((group) => (
            <TrackingAccessGroup
              key={group.id}
              group={group}
              selected={selected}
              disabled={busy || readOnly || !assignmentId}
              onChange={(ids, checked) =>
                setSelected((current) =>
                  toggleTrackingGroup(current, ids, checked),
                )
              }
            />
          ))}
        </div>
        {assignmentId && !groups.length && (
          <p>No tracking metrics are currently enabled for this site.</p>
        )}
        <p className="hint">
          Hidden metrics retain their grants. Existing viewing, admin and
          deletion rules still apply.
        </p>
      </div>
      <div className="form-actions">
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={busy || readOnly || !assignmentId}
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
                  .eq("organization_id", companyId)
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
    </>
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
