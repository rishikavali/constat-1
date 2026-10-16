"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Field, Modal } from "./ui";
import { useStore } from "./store";
import { notifySiteAccessChanged } from "@/lib/site-access-refresh";

export function DeleteSiteButton({ project }: { project: { id: string; name: string; organization_id: string } }) {
  const { role, refreshWorkspace } = useStore();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (role !== "Super Admin") return null;
  return <>
    <Button role="menuitem" variant="danger" onClick={() => { setPassword(""); setError(""); setOpen(true); }}>Delete site</Button>
    <Modal open={open} onClose={() => { if (!busy) { setOpen(false); setPassword(""); } }} title="Delete site permanently?" description={project.name}>
      <form className="form-fields" onSubmit={async event => {
        event.preventDefault(); if (busy || !password) return;
        setBusy(true); setError("");
        try {
          const response = await fetch(`/api/sites/${project.id}/delete`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationId: project.organization_id, password }) });
          setPassword("");
          const result = await response.json();
          if (!response.ok || !result.deleted) throw new Error(result.error || "Deletion has not been confirmed. Retry checks billing safely.");
          await refreshWorkspace(); notifySiteAccessChanged(project.id);
          setOpen(false); toast.success("Site permanently deleted. Future billing has stopped.");
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : "Deletion could not be confirmed. Please retry.");
          await refreshWorkspace(); notifySiteAccessChanged(project.id);
        } finally { setPassword(""); setBusy(false); }
      }}>
        <p>This permanently removes <strong>{project.name}</strong>, its operational records, tracking configuration, employee assignments and attachments. Future billing for this site will stop. No refund is issued. Necessary payment, invoice and audit evidence is retained. Other sites are unaffected.</p>
        <p>Once password verification succeeds, deletion starts and new changes to this site are blocked. If billing or cleanup cannot be confirmed, the site stays listed so you can retry safely.</p>
        <Field label="Your login password" required>
          <input type="password" autoComplete="current-password" required maxLength={128} value={password} disabled={busy} onChange={event => setPassword(event.target.value)} />
        </Field>
        {error && <p role="alert" className="error-message">{error}</p>}
        {busy && <p role="status">Verifying your password, stopping billing and removing this site…</p>}
        <div className="form-actions">
          <Button type="button" variant="secondary" disabled={busy} onClick={() => { setOpen(false); setPassword(""); }}>Cancel</Button>
          <Button type="submit" variant="danger" disabled={busy || !password}>{busy ? "Deleting…" : "Delete site permanently"}</Button>
        </div>
      </form>
    </Modal>
  </>;
}
