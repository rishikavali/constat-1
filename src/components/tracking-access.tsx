"use client";
import { SmartSelect } from "./smart-select";
import Link from "next/link";
import { workspaceHome } from "@/lib/workspace-access";
import { forwardRef, useContext, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { emptyDatabase } from "@/lib/models";
import {
  customDefinitionFromRow,
  trackingWorkspaceFromRow,
} from "@/lib/supabase/operations";
import {
  trackingAccessGroups,
} from "@/lib/tracking-group-navigation";
import { pathTrackingMetric } from "@/lib/tracking-access";
import { canChangeTrackingAccess, currentSiteAccess, currentTrackingAccess, type CurrentAccessLevel, type CurrentSiteAccess } from "@/lib/tracking-access-summary";
import { nextAccessCheck, renewalState } from "@/lib/site-renewal";
import { onSiteAccessChanged } from "@/lib/site-access-refresh";
import { sameAccessIds } from "@/lib/unsaved-changes";
import { linkedActivitySourceLists, type LinkedSource } from "@/lib/linked-metric";
import { useStore } from "./store";
import { Button, Empty, Field, Modal, UnsavedChangesPrompt } from "./ui";
import { SiteReadOnlyContext } from "./site-read-only";
import { isWorkItem } from "@/lib/work-sheet";
import { saveTrackingAccess, type TrackingGrants } from "@/lib/supabase/tracking-access";

type Group = {
  id: string;
  name: string;
  description?: string;
  items: { id: string; label: string }[];
};
type SummarySiteAccess = CurrentSiteAccess | "loading" | "error";
const accessLabels: Record<CurrentAccessLevel, string> = {
  edit: "View and edit",
  view: "View only",
  none: "No access",
};
function CurrentAccessSummary({
  groups,
  saved,
  preview,
  siteAccess,
  error,
  expanded,
  onExpandedChange,
}: {
  groups: Group[];
  saved: { viewIds: string[]; editIds: string[]; viewWorkValues: boolean } | null;
  preview?: TrackingGrants;
  siteAccess: SummarySiteAccess;
  error: string;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
}) {
  if (siteAccess === "loading")
    return <div className="tracking-current-access" role="status"><strong>Current access</strong><span>Checking site access…</span></div>;
  if (siteAccess === "unavailable" || siteAccess === "error")
    return <div className="tracking-current-access" role={siteAccess === "error" ? "alert" : "status"}>
      <strong>Current access</strong>
      <span>{siteAccess === "error" ? "Site access could not be checked. Reopen this dialog to retry." : "This site cannot currently be opened. Review its status in My Sites."}</span>
    </div>;
  if (!saved)
    return <div className="tracking-current-access" role={error ? "alert" : "status"}>
      <strong>Current access</strong>
      <span>{error ? "Current access unavailable. Retry below." : "Loading current access…"}</span>
    </div>;

  const shown = preview ?? saved;
  const access = currentTrackingAccess(groups, shown, siteAccess === "readOnly");
  return <div className="tracking-current-access">
    <details open={expanded} onToggle={event => onExpandedChange(event.currentTarget.open)}>
      <summary>
        <strong>{preview ? "Access after saving" : "Saved access"}</strong>
        <span>{access.counts.edit} can edit · {access.counts.view} view only · {access.counts.none} no access</span>
        <ChevronDown size={15} aria-hidden="true" />
      </summary>
      <div className="tracking-current-access-details">
        {access.groups.length ? access.groups.map(group => <section key={group.id}>
          <h3>{group.name}</h3>
          {group.items.map(item => <div className="tracking-current-access-item" key={item.id}>
            <span>{item.label}</span><span>{accessLabels[item.level]}</span>
          </div>)}
        </section>) : <p>No active tracking metrics at this site.</p>}
      </div>
    </details>
    {preview && <p className="hint" role="status">Unsaved changes. These counts reflect your selections below.</p>}
    {access.retainedCount > 0 && <p className="hint">{access.retainedCount} {access.retainedCount === 1 ? "grant belongs" : "grants belong"} to hidden or older metrics. These are preserved and are not included in the counts above.</p>}
    {siteAccess === "readOnly" && <p className="hint">This site is read-only. Saved edit grants are view-only where viewing is permitted; tracking access cannot be changed.</p>}
    <p className="hint">Work rates and values: {shown.viewWorkValues ? "View allowed" : "Off"}</p>
  </div>;
}
function TrackingAccessGroup({
  group,
  viewIds,
  editIds,
  linkedLists,
  disabled,
  onChange,
}: {
  group: Group;
  viewIds: string[];
  editIds: string[];
  linkedLists: Record<string, LinkedSource[]>;
  disabled: boolean;
  onChange: (id: string, level: "none" | "view" | "edit") => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const count = group.items.filter((item) => viewIds.includes(item.id)).length;
  return (
    <div className="tracking-access-group">
      <div className="tracking-access-group-heading">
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
            {group.description && <p className="hint">{group.description}</p>}
            {group.items.length === 0 && (
              <p className="hint">No metrics or activities yet</p>
            )}
            {group.items.map((item) => <div key={item.id}>
              <label className="tracking-access-level">
                <span>{item.label}</span>
                <select aria-label={`${item.label} access`} disabled={disabled}
                  value={!viewIds.includes(item.id) ? "none" : editIds.includes(item.id) ? "edit" : "view"}
                  onChange={event => onChange(item.id, event.target.value as "none" | "view" | "edit")}>
                  <option value="none">No access</option>
                  <option value="view">View only</option>
                  <option value="edit">View and edit</option>
                </select>
              </label>
              {item.id === "work-log" && <p className="hint">Work entry access is set separately for each work item below.</p>}
              {editIds.includes(item.id) && linkedLists[item.id]?.map(source =>
                <div key={source.id} className="tracking-linked-list-access">
                  <span>{viewIds.includes(source.id)
                    ? `Can select records from ${source.name}.`
                    : `Cannot select records from ${source.name} without view access.`}</span>
                  {!viewIds.includes(source.id) && <button type="button" disabled={disabled}
                    onClick={() => onChange(source.id, "view")}>Grant view-only access to {source.name}</button>}
                </div>)}
            </div>)}
          </div>
        </div>
      </div>
    </div>
  );
}

export type AccessSite = { id: string; name: string; completed?: boolean };
type AccessFormHandle = { isDirty: () => boolean; save: () => Promise<boolean> };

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
  const [pending, setPending] = useState<{ kind: "close" } | { kind: "switch"; siteId: string } | null>(null);
  const formRef = useRef<AccessFormHandle>(null);
  const project = projects.find((site) => site.id === siteId) ?? projects[0];
  function beforeClose() {
    if (busy) return false;
    if (formRef.current?.isDirty()) {
      setPending({ kind: "close" });
      return false;
    }
    return true;
  }
  function requestClose() { if (beforeClose()) onClose(); }
  function requestSite(nextSiteId: string) {
    if (busy || nextSiteId === siteId) return;
    if (formRef.current?.isDirty()) setPending({ kind: "switch", siteId: nextSiteId });
    else setSiteId(nextSiteId);
  }
  return (
    <>
    <Modal
      open
      title="Tracking access"
      className={`tracking-access-modal${project ? " has-site" : ""}`}
      description={employeeName}
      onBeforeClose={beforeClose}
      onClose={onClose}
    >
      <div className="tracking-access-site">
        <Field label="Site">
          <SmartSelect
            searchable={projects.length > 4}
            value={project?.id ?? ""}
            disabled={busy || !projects.length}
            onChange={(event) => requestSite(event.target.value)}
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
        {!project && <p className="hint">Your workspace site stays unchanged.</p>}
      </div>
      {project ? (
        <SiteTrackingAccessForm
          ref={formRef}
          key={`${companyId}:${profileId}:${project.id}`}
          companyId={companyId}
          projectId={project.id}
          profileId={profileId}
          readOnly={Boolean(project.completed)}
          busy={busy}
          setBusy={setBusy}
          onClose={onClose}
          onRequestClose={requestClose}
        />
      ) : (
        <>
          <p>
            Assign a site through Project access first. New assignments have no
            tracking entry permissions.
          </p>
          <div className="form-actions">
            <Button variant="secondary" onClick={requestClose}>Cancel</Button>
          </div>
        </>
      )}
    </Modal>
    <UnsavedChangesPrompt open={pending !== null} switching={pending?.kind === "switch"} busy={busy}
      onStay={() => setPending(null)}
      onDiscard={() => {
        if (pending?.kind === "switch") setSiteId(pending.siteId);
        else onClose();
        setPending(null);
      }}
      onSave={pending?.kind === "switch" ? () => void (async () => {
        const target = pending.siteId;
        const saved = await formRef.current?.save();
        setPending(null);
        if (saved) setSiteId(target);
      })() : undefined} />
    </>
  );
}

const SiteTrackingAccessForm = forwardRef<AccessFormHandle, {
  companyId: string;
  projectId: string;
  profileId: string;
  readOnly: boolean;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onClose: () => void;
  onRequestClose: () => void;
}>(function SiteTrackingAccessForm({
  companyId,
  projectId,
  profileId,
  readOnly,
  busy,
  setBusy,
  onClose,
  onRequestClose,
}, ref) {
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
  const [linkedLists, setLinkedLists] = useState<Record<string, LinkedSource[]>>({});
  const [viewIds, setViewIds] = useState<string[]>([]);
  const [editIds, setEditIds] = useState<string[]>([]);
  const [viewWorkValues, setViewWorkValues] = useState(false);
  const [assignmentId, setAssignmentId] = useState("");
  const [opened, setOpened] = useState<{ viewIds: string[]; editIds: string[]; viewWorkValues: boolean } | null>(null);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const savingRef = useRef(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [siteAccess, setSiteAccess] = useState<{ projectId: string; access: SummarySiteAccess }>({
    projectId: "", access: "loading",
  });
  useEffect(() => {
    if (mode !== "supabase") return;
    let active = true;
    let request = 0;
    let boundaryTimer: number | undefined;
    async function check() {
      const current = ++request;
      window.clearTimeout(boundaryTimer);
      setSiteAccess({ projectId, access: "loading" });
      try {
        const { data, error: accessError } = await supabase.rpc("project_renewal_status", { target_project_id: projectId });
        if (!active || current !== request) return;
        if (accessError?.code === "42501") {
          setSiteAccess({ projectId, access: "unavailable" });
          return;
        }
        if (accessError) throw new Error("Site access could not be checked.");
        const renewal = renewalState(data, projectId);
        setSiteAccess({ projectId, access: currentSiteAccess(renewal, projectId) });
        const delay = nextAccessCheck(renewal);
        if (delay !== null) boundaryTimer = window.setTimeout(() => void check(), delay);
      } catch {
        if (active && current === request) setSiteAccess({ projectId, access: "error" });
      }
    }
    void check();
    const unsubscribe = onSiteAccessChanged(id => { if (id === projectId) void check(); });
    const onFocus = () => void check();
    window.addEventListener("focus", onFocus);
    const interval = window.setInterval(() => void check(), 60_000);
    return () => {
      active = false;
      request++;
      window.clearTimeout(boundaryTimer);
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      unsubscribe();
    };
  }, [mode, projectId, supabase]);
  const summarySiteAccess: SummarySiteAccess = mode === "supabase"
    ? siteAccess.projectId === projectId ? siteAccess.access : "loading"
    : readOnly ? "readOnly" : "writable";
  const editingDisabled = busy || !assignmentId || !canChangeTrackingAccess(summarySiteAccess, readOnly);
  useEffect(() => {
    let current = true;
    async function load() {
      setAssignmentId("");
      setOpened(null);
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
          setGroups(trackingAccessGroups(demoDb, projectId));
          setLinkedLists(linkedActivitySourceLists(demoDb, projectId));
          setEditIds(assignment.trackingMetricIds ?? []);
          setViewIds(assignment.trackingViewMetricIds ?? assignment.trackingMetricIds ?? []);
          setViewWorkValues(assignment.viewWorkValues === true);
          setOpened({ editIds: assignment.trackingMetricIds ?? [], viewIds: assignment.trackingViewMetricIds ?? assignment.trackingMetricIds ?? [], viewWorkValues: assignment.viewWorkValues === true });
          setAssignmentId(assignment.id);
          return;
        }
        const [assignment, settings, definitions] = await Promise.all([
          supabase
            .from("project_memberships")
            .select("id,tracking_metric_ids,tracking_view_metric_ids,view_work_values,status")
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
        const nextEditIds = assignment.data.tracking_metric_ids ?? [];
        const nextViewIds = assignment.data.tracking_view_metric_ids ?? nextEditIds;
        setGroups(trackingAccessGroups(db, projectId));
        setLinkedLists(linkedActivitySourceLists(db, projectId));
        setEditIds(nextEditIds);
        setViewIds(nextViewIds);
        setViewWorkValues(assignment.data.view_work_values);
        setOpened({ editIds: nextEditIds, viewIds: nextViewIds, viewWorkValues: assignment.data.view_work_values });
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
  const isDirty = () => Boolean(opened && assignmentId &&
    (!sameAccessIds(editIds, opened.editIds) || !sameAccessIds(viewIds, opened.viewIds) || viewWorkValues !== opened.viewWorkValues));
  async function save(): Promise<boolean> {
    if (savingRef.current || editingDisabled || !opened) return false;
    savingRef.current = true;
    setBusy(true);
    setError("");
    try {
      let saved: TrackingGrants = { editIds: [...editIds], viewIds: [...viewIds], viewWorkValues };
      if (mode === "demo") auth.setTrackingAccess(profileId, projectId, editIds, viewIds, viewWorkValues);
      else {
        saved = await saveTrackingAccess(supabase, { assignmentId, companyId, projectId, profileId }, opened, saved);
      }
      setOpened(saved);
      setEditIds(saved.editIds);
      setViewIds(saved.viewIds);
      setViewWorkValues(saved.viewWorkValues);
      if (mode !== "demo") await refreshWorkspace().catch(() => {});
      toast.success("Tracking access saved.");
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Tracking access could not be saved.");
      return false;
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  }
  useImperativeHandle(ref, () => ({ isDirty, save }));
  return (
    <>
      <CurrentAccessSummary groups={groups} saved={assignmentId ? opened : null}
        preview={isDirty() ? { viewIds, editIds, viewWorkValues } : undefined} siteAccess={summarySiteAccess} error={error}
        expanded={summaryExpanded} onExpandedChange={setSummaryExpanded} />
      <p className="hint tracking-access-site-hint">Your workspace site stays unchanged.</p>
      <div className="tracking-access-body">
        <p className="hint">
          Choose what this Employee can view or edit on this site. Site access is managed separately.
        </p>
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
              viewIds={viewIds}
              editIds={editIds}
              linkedLists={linkedLists}
              disabled={editingDisabled}
              onChange={(id, level) => {
                setViewIds(current => level === "none" ? current.filter(item => item !== id) : [...new Set([...current, id])]);
                setEditIds(current => level === "edit" ? [...new Set([...current, id])] : current.filter(item => item !== id));
              }}
            />
          ))}
        </div>
        {assignmentId && <label className="tracking-work-value-grant">
          <input type="checkbox" checked={viewWorkValues} disabled={editingDisabled}
            onChange={event => setViewWorkValues(event.target.checked)} />
          <span><strong>View work rates and values</strong><small>Allow this employee to see Work Sheet valuation at this site. Quantity entry access stays separate.</small></span>
        </label>}
        {assignmentId && !groups.length && (
          <p>No tracking metrics are currently enabled for this site.</p>
        )}
        <p className="hint">
          Hidden metrics retain their grants. Site read-only and date restrictions still apply.
        </p>
      </div>
      <div className="form-actions">
        <Button variant="secondary" disabled={busy} onClick={onRequestClose}>Cancel</Button>
        <Button
          disabled={editingDisabled}
          onClick={() => void save().then(saved => { if (saved) onClose(); })}
        >
          {busy ? "Saving…" : "Save tracking access"}
        </Button>
      </div>
    </>
  );
});

export function TrackingEntryGate({
  path,
  children,
}: {
  path: string;
  children: React.ReactNode;
}) {
  const { db, selection, trackingMetricIds, trackingViewMetricIds, canViewSummaries } = useStore();
  const viewIds = trackingViewMetricIds ?? trackingMetricIds;
  const inherited = useContext(SiteReadOnlyContext);
  const metric = pathTrackingMetric(path);
  const storePage = path === "/stores";
  const workSheet = path === "/work-log";
  const workItemGranted = (ids: readonly string[]) => ids.some(id => id.startsWith("custom:") &&
    db.customTrackingDefinitions.some(definition => definition.projectId === selection.projectId &&
      definition.id === id.slice(7) && isWorkItem(definition)));
  const noAccess = viewIds !== null && metric !== null &&
    !viewIds.includes(metric) && !(storePage && viewIds.includes("store-items")) &&
    !(workSheet && workItemGranted(viewIds));
  const viewOnly =
    trackingMetricIds !== null &&
    metric !== null &&
    !trackingMetricIds.includes(metric) &&
    !(storePage && trackingMetricIds.includes("store-items")) &&
    !(workSheet && workItemGranted(trackingMetricIds));
  if (noAccess) return <Empty
    title="Tracking metric unavailable"
    description="Ask your company Super Admin for access to this metric."
    action={<Link href={workspaceHome(canViewSummaries)}>Go to {canViewSummaries ? "Dashboard" : "On site"}</Link>}
  />;
  return (
    <SiteReadOnlyContext.Provider value={inherited || viewOnly}>
      {children}
    </SiteReadOnlyContext.Provider>
  );
}
