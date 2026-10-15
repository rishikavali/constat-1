"use client";
import { useState } from "react";
import { toast } from "sonner";
import { useStore } from "./store";
import { Button, Modal } from "./ui";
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
  const { setProjectAccess } = useStore();
  const [selected, setSelected] = useState(assignedIds);
  // Track successful writes so a partial failure can be retried safely.
  const [saved, setSaved] = useState(assignedIds);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
            <label key={project.id}>
              <input
                type="checkbox"
                checked={selected.includes(project.id)}
                disabled={busy}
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
                {project.completed && (
                  <small className="cell-sub">
                    Completed · historical viewing only
                  </small>
                )}
              </span>
            </label>
          ))}
        </div>
        {error && (
          <p role="alert" className="error-message">
            {error}
          </p>
        )}
        <div className="form-actions">
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save project access"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
