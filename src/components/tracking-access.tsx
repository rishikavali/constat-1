"use client";
import { SmartSelect } from "./smart-select";
import Link from "next/link";
import { workspaceHome } from "@/lib/workspace-access";
import { forwardRef, useContext, useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import { Check, ChevronDown, Eye, Minus } from "lucide-react";
import { toast } from "sonner";
import { emptyDatabase } from "@/lib/models";
import { employeeRegisters } from "@/lib/employee-register";
import {
  customDefinitionFromRow,
  trackingWorkspaceFromRow,
} from "@/lib/supabase/operations";
import {
  trackingAccessGroups, type TrackingAccessGroup as Group, type TrackingAccessItem,
} from "@/lib/tracking-group-navigation";
import { pathTrackingMetric } from "@/lib/tracking-access";
import { isLegacyMaterial, siteUsesLegacyMaterials } from "@/lib/tracking-workspace";
import {
  accessItemIds, changeSelectedAccess, changeWorkSheetAccess, nextAccessChoice, selectedItemAccess,
  type AccessChoice, type AccessLevel,
} from "@/lib/tracking-access-selection";
import { canChangeTrackingAccess, currentSiteAccess, type CurrentSiteAccess } from "@/lib/tracking-access-summary";
import { nextAccessCheck, renewalState } from "@/lib/site-renewal";
import { onSiteAccessChanged } from "@/lib/site-access-refresh";
import { sameAccessIds } from "@/lib/unsaved-changes";
import { linkedActivitySourceLists, type LinkedSource } from "@/lib/linked-metric";
import { useStore } from "./store";
import { Button, Empty, Field, Modal, UnsavedChangesPrompt } from "./ui";
import { SiteReadOnlyContext, SiteWritesAllowedContext } from "./site-read-only";
import { isWorkItem } from "@/lib/work-sheet";
import { saveTrackingAccess, type TrackingGrants } from "@/lib/supabase/tracking-access";
import { WHOLE_WORK_SHEET } from "@/lib/whole-work-sheet-access";

type SummarySiteAccess = CurrentSiteAccess | "loading" | "error";

const permissionLabels: Record<AccessLevel, string> = {
  none: "No access",
  view: "View only",
  edit: "View & edit",
  mixed: "Mixed",
};
const permissionIcons = { view: Eye, edit: Check, mixed: Minus };
type UpdateAccess = (ids: string[], level: AccessChoice, label: string, wholeWorkSheet?: boolean) => void;

function AccessControl({ label, level, disabled, onChange }: {
  label: string; level: AccessLevel; disabled: boolean; onChange: (level: AccessChoice) => void;
}) {
  const Icon = level === "none" ? null : permissionIcons[level];
  return <button type="button" className="tracking-access-permission" data-level={level} disabled={disabled}
    aria-label={`${label} access, ${permissionLabels[level]}`}
    onClick={() => onChange(nextAccessChoice(level))}>
    <span className="tracking-access-permission-box" aria-hidden="true">
      {Icon && <Icon size={12} strokeWidth={1.8} />}
    </span>
    <span className="tracking-access-permission-name">{label}</span>
    <span className="tracking-access-permission-status">{permissionLabels[level]}</span>
  </button>;
}

function AccessRow({ item, viewIds, editIds, linkedLists, disabled, onChange }: {
  item: TrackingAccessItem; viewIds: string[]; editIds: string[];
  linkedLists: Record<string, LinkedSource[]>; disabled: boolean;
  onChange: UpdateAccess;
}) {
  const ids = accessItemIds(item);
  const wholeWorkSheet = item.id === "work-log";
  const selection = { viewIds, editIds };
  const level = selectedItemAccess(item, selection);
  const editedIds = wholeWorkSheet && viewIds.includes(WHOLE_WORK_SHEET)
    ? (level === "edit" ? ids : [])
    : ids.filter(id => editIds.includes(id));
  const missingSources = [...new Map(editedIds
    .flatMap(id => linkedLists[id] ?? []).filter(source => !viewIds.includes(source.id))
    .map(source => [source.id, source])).values()];
  return <div className="tracking-access-metric">
    <AccessControl label={item.label} level={level} disabled={disabled}
      onChange={level => onChange(ids, level, item.label, wholeWorkSheet)} />
    {missingSources.map(source => {
      const employeeSource = employeeRegisters.some(register => register.id === source.id);
      return <div key={source.id} className="tracking-linked-list-access">
        <span>Recording needs view access to {source.name}.{employeeSource && " Change access in Employees."}</span>
        {!employeeSource && <button type="button" disabled={disabled}
          onClick={() => onChange([source.id], "view", source.name)}>Allow viewing</button>}
      </div>;
    })}
  </div>;
}

export function TrackingAccessGroup({ group, viewIds, editIds, linkedLists, disabled, onChange }: {
  group: Group; viewIds: string[]; editIds: string[]; linkedLists: Record<string, LinkedSource[]>;
  disabled: boolean; onChange: UpdateAccess;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  return <div className="tracking-access-group">
    <div className="tracking-access-group-heading">
      <button type="button" className="tracking-access-toggle" id={`${id}-toggle`}
        aria-expanded={expanded} aria-controls={`${id}-metrics`} onClick={() => setExpanded(open => !open)}>
        <span>{group.name}</span><small>{group.items.length} {group.items.length === 1 ? "metric" : "metrics"}</small>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
    </div>
    <div id={`${id}-metrics`} role="group" aria-labelledby={`${id}-toggle`} aria-hidden={!expanded} inert={!expanded}
      className={`tracking-access-panel${expanded ? " is-expanded" : ""}`}>
      <div className="tracking-access-clip"><div className="tracking-access-items">
        {!group.items.length && <p className="hint">No metrics in this group.</p>}
        {group.items.map(item => <AccessRow key={item.id} item={item} viewIds={viewIds} editIds={editIds}
          linkedLists={linkedLists} disabled={disabled} onChange={onChange} />)}
      </div></div>
    </div>
  </div>;
}

export type AccessSite = { id: string; name: string; completed?: boolean };
type AccessFormHandle = { isDirty: () => boolean; save: () => Promise<boolean> };

export function TrackingAccessEditor({
  companyId,
  profileId,
  employeeName,
  projects,
  initialSiteId,
  onClose,
}: {
  companyId: string;
  profileId: string;
  employeeName: string;
  projects: AccessSite[];
  initialSiteId?: string;
  onClose: () => void;
}) {
  const [siteId, setSiteId] = useState(projects.find(site => site.id === initialSiteId)?.id ?? projects[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [savedOnSwitch, setSavedOnSwitch] = useState(false);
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
  function switchSite(nextSiteId: string, saved = false) {
    setSiteId(nextSiteId);
    setSavedOnSwitch(saved);
  }
  function requestSite(nextSiteId: string) {
    if (busy || nextSiteId === siteId) return;
    if (formRef.current?.isDirty()) setPending({ kind: "switch", siteId: nextSiteId });
    else switchSite(nextSiteId);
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
        {!project && <p className="hint">Choose an assigned site.</p>}
        {project && <p className="hint">Select a box to change access.</p>}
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
          savedOnSwitch={savedOnSwitch}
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
      onStay={() => setPending(current => current === pending ? null : current)}
      onDiscard={() => {
        if (pending?.kind === "switch") switchSite(pending.siteId);
        else onClose();
        setPending(null);
      }}
      onSave={pending?.kind === "switch" ? () => void (async () => {
        const target = pending.siteId;
        const saved = await formRef.current?.save();
        setPending(null);
        if (saved) switchSite(target, true);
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
  savedOnSwitch: boolean;
  onClose: () => void;
  onRequestClose: () => void;
}>(function SiteTrackingAccessForm({
  companyId,
  projectId,
  profileId,
  readOnly,
  busy,
  setBusy,
  savedOnSwitch,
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
    workspace,
  } = useStore();
  const canManageWorkValues = mode === "supabase" && workspace.organizationMemberships.some(row =>
    row.organization_id === companyId && row.profile_id === profileId && row.role === "employee" &&
    row.status === "approved" && row.can_view_summaries);
  const demoDb = mode === "demo" ? localDb : null;
  const accessProject = localDb.projects.find(project => project.id === projectId);
  const demoMemberships = mode === "demo" ? memberships : null;
  const [groups, setGroups] = useState<Group[]>([]);
  const [linkedLists, setLinkedLists] = useState<Record<string, LinkedSource[]>>({});
  const [viewIds, setViewIds] = useState<string[]>([]);
  const [editIds, setEditIds] = useState<string[]>([]);
  const [permissionAnnouncement, setPermissionAnnouncement] = useState("");
  const [viewWorkValues, setViewWorkValues] = useState(false);
  const [assignmentId, setAssignmentId] = useState("");
  const [opened, setOpened] = useState<{ viewIds: string[]; editIds: string[]; viewWorkValues: boolean } | null>(null);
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
        if (accessProject) db.projects = [accessProject];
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
    accessProject,
    companyId,
    projectId,
    profileId,
    retry,
    demoDb,
    demoMemberships,
  ]);
  const savedWorkValueChoice = canManageWorkValues ? viewWorkValues : opened?.viewWorkValues ?? false;
  const isDirty = () => Boolean(opened && assignmentId &&
    (!sameAccessIds(editIds, opened.editIds) || !sameAccessIds(viewIds, opened.viewIds) || savedWorkValueChoice !== opened.viewWorkValues));
  async function save(): Promise<boolean> {
    if (savingRef.current || editingDisabled || !opened) return false;
    savingRef.current = true;
    setBusy(true);
    setError("");
    try {
      let saved: TrackingGrants = { editIds: [...editIds], viewIds: [...viewIds], viewWorkValues: savedWorkValueChoice };
      if (mode === "demo") auth.setTrackingAccess(profileId, projectId, editIds, viewIds, savedWorkValueChoice);
      else {
        saved = await saveTrackingAccess(supabase, { assignmentId, companyId, projectId, profileId }, opened, saved);
      }
      setOpened(saved);
      setEditIds(saved.editIds);
      setViewIds(saved.viewIds);
      setViewWorkValues(saved.viewWorkValues);
      if (mode !== "demo") await refreshWorkspace().catch(() => {});
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Tracking access could not be saved.");
      return false;
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  }
  const updateAccess: UpdateAccess = (ids, level, label, wholeWorkSheet) => {
    const next = wholeWorkSheet ? changeWorkSheetAccess({ viewIds, editIds }, ids, level)
      : changeSelectedAccess({ viewIds, editIds }, ids, level);
    setViewIds(next.viewIds);
    setEditIds(next.editIds);
    setPermissionAnnouncement(`${label}, ${permissionLabels[level]}.`);
  };
  useImperativeHandle(ref, () => ({ isDirty, save }));
  return (
    <>
      <span className="visually-hidden" role="status">{permissionAnnouncement}</span>
      <div className="tracking-access-body">
        {summarySiteAccess === "readOnly" && <p className="hint" role="status">This site is read-only.</p>}
        {(summarySiteAccess === "error" || summarySiteAccess === "unavailable") && <p className="error-message" role="alert">
          {summarySiteAccess === "error" ? "Site access could not be checked. Reopen this dialog to retry." : "This site is currently unavailable."}
        </p>}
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
              onChange={updateAccess}
            />
          ))}
        </div>
        {assignmentId && canManageWorkValues && <details className="tracking-access-more">
          <summary>More permissions<ChevronDown size={14} aria-hidden="true" /></summary>
          <label className="tracking-work-value-grant">
            <input type="checkbox" checked={viewWorkValues} disabled={editingDisabled}
              onChange={event => setViewWorkValues(event.target.checked)} />
            <span>View work rates and values</span>
          </label>
        </details>}
        {assignmentId && !groups.length && <p>No tracking metrics are currently enabled for this site.</p>}
      </div>
      <div className="form-actions">
        <span className="tracking-access-save-state" role="status">
          {isDirty() ? "Unsaved changes" : savedOnSwitch ? "Previous site saved." : ""}
        </span>
        <Button variant="secondary" disabled={busy} onClick={onRequestClose}>Cancel</Button>
        <Button
          disabled={editingDisabled}
          aria-label="Save tracking access"
          onClick={() => void save().then(saved => {
            if (!saved) return;
            onClose();
            toast.success("Tracking access saved.", { className: "tracking-access-saved-toast" });
          })}
        >
          {busy ? "Saving…" : "Save"}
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
  const { db, selection, trackingMetricIds, trackingViewMetricIds, canViewSummaries, readOnly } = useStore();
  const viewIds = trackingViewMetricIds ?? trackingMetricIds;
  const inherited = useContext(SiteReadOnlyContext);
  // Material Log checks each visible register's own grants, including on sites without legacy defaults.
  const metric = path === "/materials" ? null : pathTrackingMetric(path);
  const unconfiguredMaterial = metric !== null && isLegacyMaterial(metric) &&
    !siteUsesLegacyMaterials(db, selection.projectId);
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
  if (unconfiguredMaterial) return <Empty title="This material register is unavailable"
    description="Materials are configured separately for each site."
    action={<Link href="/tracking-groups/Materials">Open Materials</Link>} />;
  if (noAccess) return <Empty
    title="Tracking metric unavailable"
    description="Ask your company Super Admin for access to this metric."
    action={<Link href={workspaceHome(canViewSummaries)}>Go to {canViewSummaries ? "Dashboard" : "On site"}</Link>}
  />;
  return (
    <SiteWritesAllowedContext.Provider value={!readOnly}>
      <SiteReadOnlyContext.Provider value={inherited || viewOnly}>
        {children}
      </SiteReadOnlyContext.Provider>
    </SiteWritesAllowedContext.Provider>
  );
}
