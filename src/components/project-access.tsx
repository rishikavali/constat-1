"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { emptyDatabase, type Database } from "@/lib/models";
import { projectAssignmentRestriction, renewalState } from "@/lib/site-renewal";
import { customDefinitionFromRow, trackingWorkspaceFromRow } from "@/lib/supabase/operations";
import { readAllRows } from "@/lib/supabase/read-all";
import { profileWorkValueAccess } from "@/lib/supabase/workspace";
import { employeeMetricIds, employeeViewMetricIds } from "@/lib/tracking-access";
import { siteAccessFromState, type CurrentSiteAccess } from "@/lib/tracking-access-summary";
import { toast } from "sonner";
import { useStore } from "./store";
import { Button, Modal, ModalDismiss } from "./ui";
import { SiteAccessSummary } from "./site-access-summary";
import type { AccessSite } from "./tracking-access";

export function ProjectAccessEditor({
  companyId,
  profileId,
  employeeName,
  projects,
  assignedIds,
  onClose,
}: {
  companyId: string;
  profileId: string;
  employeeName: string;
  projects: AccessSite[];
  assignedIds: string[];
  onClose: () => void;
}) {
  const { db, workspace, setProjectAccess, supabase } = useStore();
  const [selected, setSelected] = useState(assignedIds);
  // Track successful writes so a partial failure can be retried safely.
  const [saved, setSaved] = useState(assignedIds);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [checks, setChecks] = useState<Record<string, { restriction: string | null; access?: CurrentSiteAccess; failed?: boolean }>>({});
  const [retry, setRetry] = useState(0);
  const siteIds = projects.map(project => project.id).join(",");
  // The store only has tracking configuration for the currently selected site.
  // Load the assigned sites together, independently of the assignment controls.
  const assignedSites = assignedIds.join(",");
  const [catalog, setCatalog] = useState<{ sites: string; data: Database | null }>();
  useEffect(() => {
    if (!assignedSites) return;
    let active = true;
    const ids = assignedSites.split(",");
    void Promise.all([
      readAllRows((from, to) => supabase.from("project_tracking_workspaces").select("*", { count: "exact" })
        .eq("organization_id", companyId).in("project_id", ids).order("id").range(from, to)),
      readAllRows((from, to) => supabase.from("custom_tracking_definitions").select("*", { count: "exact" })
        .eq("organization_id", companyId).in("project_id", ids).order("id").range(from, to)),
    ]).then(([settings, definitions]) => {
      if (!active) return;
      const data = emptyDatabase();
      data.trackingWorkspaces = settings.data.map(trackingWorkspaceFromRow);
      data.customTrackingDefinitions = definitions.data.map(customDefinitionFromRow);
      setCatalog({ sites: assignedSites, data });
    }).catch(() => { if (active) setCatalog({ sites: assignedSites, data: null }); });
    return () => { active = false; };
  }, [assignedSites, companyId, supabase]);
  const siteDb = catalog?.sites === assignedSites && catalog.data ? { ...catalog.data, projects: db.projects } : null;

  function summary(id: string) {
    const check = checks[id];
    if (!check || catalog?.sites !== assignedSites) return <span className="site-access-summary">Loading access…</span>;
    if (!check.access || !siteDb) return <span className="site-access-summary">Access summary unavailable. Reopen to retry.</span>;
    return <SiteAccessSummary db={siteDb} projectId={id} siteAccess={check.access}
      grants={{
        editIds: employeeMetricIds(workspace.projectMemberships, companyId, id, profileId),
        viewIds: employeeViewMetricIds(workspace.projectMemberships, companyId, id, profileId),
      }}
      workValues={profileWorkValueAccess(workspace, companyId, id, profileId)}
    />;
  }

  useEffect(() => {
    let active = true;
    void Promise.all(siteIds.split(",").filter(Boolean).map(async id => {
      try {
        const result = await supabase.rpc("project_renewal_status", { target_project_id: id });
        if (result.error) throw new Error();
        const state = renewalState(result.data, id);
        return [id, { restriction: projectAssignmentRestriction(state), access: siteAccessFromState(state) }] as const;
      } catch {
        return [id, { restriction: "Site access could not be checked. No assignment will be changed for this site.", failed: true }] as const;
      }
    })).then(results => { if (active) setChecks(Object.fromEntries(results)); });
    return () => { active = false; };
  }, [siteIds, supabase, retry]);
  return (
    <Modal
      open
      title="Project access"
      description={employeeName}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <p>
        Select the sites this Employee can open. No selection means no site
        access. Tracking entry permissions are configured separately; existing
        grants are preserved.
      </p>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError("");
          let changed = 0;
          try {
            for (const project of projects) {
              const enabled = selected.includes(project.id);
              if (enabled === saved.includes(project.id)) continue;
              if (!checks[project.id] || checks[project.id].restriction) throw new Error(checks[project.id]?.restriction ?? "Site access is still being checked.");
              await setProjectAccess(profileId, project.id, enabled);
              setSaved((ids) =>
                enabled
                  ? [...ids, project.id]
                  : ids.filter((id) => id !== project.id),
              );
              changed++;
            }
            toast.success("Project access saved.");
            onClose();
          } catch (caught) {
            setError(
              `${changed ? "Some assignments were saved. " : ""}${caught instanceof Error ? caught.message : "Project access could not be saved."} Review the selection and retry to save remaining changes.`,
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="project-access-options">
          {projects.map((project) => (
            <div key={project.id}>
            <label>
              <input
                type="checkbox"
                checked={selected.includes(project.id)}
                disabled={busy || !checks[project.id] || !!checks[project.id].restriction}
                aria-describedby={`assignment-${project.id}`}
                onChange={(event) =>
                  setSelected((ids) =>
                    event.target.checked
                      ? [...ids, project.id]
                      : ids.filter((id) => id !== project.id),
                  )
                }
              />
              <span>
                {project.name}
              </span>
            </label>
            <div id={`assignment-${project.id}`} role="status">
              {assignedIds.includes(project.id) && summary(project.id)}
              <small className="cell-sub">
                {!checks[project.id] ? "Checking site access…" : checks[project.id].restriction}
              </small>
            </div>
            {checks[project.id]?.restriction && !checks[project.id].failed && <Link href={`/my-sites#subscription-${project.id}`}>Review site access</Link>}
            </div>
          ))}
        </div>
        {Object.values(checks).some(check => check.failed) && <Button type="button" variant="secondary" disabled={busy} onClick={() => setRetry(value => value + 1)}>Retry access check</Button>}
        {error && (
          <p role="alert" className="error-message">
            {error}
          </p>
        )}
        <div className="form-actions">
          <ModalDismiss><Button type="button" variant="secondary" disabled={busy}>
            Cancel
          </Button></ModalDismiss>
          <Button type="submit" disabled={busy || !projects.some(project => selected.includes(project.id) !== saved.includes(project.id))}>
            {busy ? "Saving…" : "Save project access"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
