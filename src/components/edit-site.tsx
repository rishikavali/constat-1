"use client";
import { useContext, useState } from "react";
import { toast } from "sonner";
import { siteDetailsSchema, type ProjectInput } from "@/lib/project-entry";
import { updateSiteDetails } from "@/lib/supabase/projects";
import type { WorkspaceProject } from "@/lib/supabase/workspace";
import { useStore } from "./store";
import { Button, Field, Modal, ModalDismiss } from "./ui";
import { SiteReadOnlyContext } from "./site-read-only";

type EditableSite = Pick<WorkspaceProject, "id" | "organization_id" | "name" | "location" | "description" | "status">;

export function EditSiteButton({ project }: { project: EditableSite }) {
  const { role } = useStore();
  const [open, setOpen] = useState(false);
  const readOnly = useContext(SiteReadOnlyContext);
  if (role !== "Super Admin") return null;
  return <>
    <Button role="menuitem" variant="secondary" aria-haspopup="dialog" disabled={readOnly || project.status === "completed"} onClick={() => setOpen(true)}>Edit site</Button>
    {open && !readOnly && <EditSiteForm key={project.id} project={project} onClose={() => setOpen(false)} />}
  </>;
}

function EditSiteForm({ project, onClose }: { project: EditableSite; onClose: () => void }) {
  const { supabase, refreshWorkspace } = useStore();
  const [form, setForm] = useState<ProjectInput>({
    name: project.name, location: project.location,
    description: project.description ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [errors, setErrors] = useState<Partial<Record<keyof ProjectInput, string>>>({});
  const set = (key: keyof ProjectInput, value: string) => setForm(current => ({ ...current, [key]: value }));
  return <Modal open title="Edit site" description={project.name} onClose={() => { if (!busy) onClose(); }}>
    <form className="form-fields" noValidate onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      setError("");
      const parsed = siteDetailsSchema.safeParse(form);
      setErrors(parsed.success ? {} : Object.fromEntries(parsed.error.issues.map(issue => [issue.path[0], issue.message])));
      if (!parsed.success) return;
      setBusy(true);
      try {
        await updateSiteDetails(supabase, project, parsed.data);
        await refreshWorkspace();
        toast.success("Site details saved.");
        onClose();
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Site details could not be saved.");
      } finally { setBusy(false); }
    }}>
      <Field label="Project name" required error={errors.name}>
        <input maxLength={200} value={form.name} disabled={busy} aria-invalid={!!errors.name} onChange={event => set("name", event.target.value)} />
      </Field>
      <Field label="Site location" required error={errors.location}>
        <input maxLength={200} value={form.location} disabled={busy} aria-invalid={!!errors.location} onChange={event => set("location", event.target.value)} />
      </Field>
      <Field label="Description" error={errors.description}>
        <textarea maxLength={2000} value={form.description} disabled={busy} aria-invalid={!!errors.description} onChange={event => set("description", event.target.value)} />
      </Field>
      {error && <p role="alert" className="error-message">{error}</p>}
      <div className="form-actions">
        <ModalDismiss><Button type="button" variant="secondary" disabled={busy}>Cancel</Button></ModalDismiss>
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save changes"}</Button>
      </div>
    </form>
  </Modal>;
}
