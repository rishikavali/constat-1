"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { projectAssignmentRestriction, renewalState } from "@/lib/site-renewal";
import { toast } from "sonner";
import { useStore } from "./store";
import { Button, Modal, ModalDismiss } from "./ui";
import type { AccessSite } from "./tracking-access";

export function ProjectAccessEditor({
  profileId,
  employeeName,
  projects,
  assignedIds,
  onClose,
}: {
  profileId: string;
  employeeName: string;
  projects: AccessSite[];
  assignedIds: string[];
  onClose: () => void;
}) {
  const { setProjectAccess, supabase } = useStore();
  const [selected, setSelected] = useState(assignedIds);
  // Track successful writes so a partial failure can be retried safely.
  const [saved, setSaved] = useState(assignedIds);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [checks, setChecks] = useState<Record<string, { restriction: string | null; failed?: boolean }>>({});
  const [retry, setRetry] = useState(0);
  const siteIds = projects.map(project => project.id).join(",");
  useEffect(() => {
    let active = true;
    void Promise.all(siteIds.split(",").filter(Boolean).map(async id => {
      try {
        const result = await supabase.rpc("project_renewal_status", { target_project_id: id });
        if (result.error) throw new Error();
        return [id, { restriction: projectAssignmentRestriction(renewalState(result.data, id)) }] as const;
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
            <small id={`assignment-${project.id}`} className="cell-sub" role="status">
              {!checks[project.id] ? "Checking site access…" : checks[project.id].restriction}
            </small>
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
