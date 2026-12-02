"use client";
import { useEffect, useState } from "react";
import { useStore } from "./store";
import { Button, Modal } from "./ui";
import type { WorkspaceProject } from "@/lib/supabase/workspace";
import { notifySiteAccessChanged } from "@/lib/site-access-refresh";
import { prepaidCoverageMessage, type SiteRenewalState } from "@/lib/site-renewal";
import { billingDate } from "@/lib/site-billing-display";

export function CompleteSiteButton({ project, label = "Complete site" }: { label?: string; project: { id: string; name: string; organization_id: string } }) {
  const { role, refreshWorkspace } = useStore();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<({ effective: string | null; resumable?: boolean; currentPeriodEnd: string | null } & Pick<SiteRenewalState, "nextPeriodStart" | "nextPeriodEnd">) | null>(null);
  const [error, setError] = useState("");
  const [attempted, setAttempted] = useState(false);
  async function check(confirm: boolean) {
    if (busy) return;
    setBusy(true); setError("");
    if (confirm) setAttempted(true);
    try {
      const response = await fetch(`/api/sites/${project.id}/complete`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId: project.organization_id, confirm }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Completion could not be confirmed.");
      if (data.completed) { notifySiteAccessChanged(project.id); await refreshWorkspace(); setOpen(false); }
      else setPreview(data);
    } catch (e) { if (confirm) { notifySiteAccessChanged(project.id); await refreshWorkspace(); } setError(e instanceof Error ? e.message : "Completion could not be confirmed."); }
    finally { setBusy(false); }
  }
  if (role !== "Super Admin") return null;
  return <>
    <Button role="menuitem" variant="secondary" onClick={() => { setOpen(true); setPreview(null); setAttempted(false); void check(false); }}>{label}</Button>
    <Modal open={open} onClose={() => { if (!busy) setOpen(false); }} title={`Complete ${project.name}?`} description="Stops new tracking and preserves this site's history.">
      <p>Completing this site makes its records and configuration read-only. {preview?.resumable ? "Confirming completion pauses automatic billing. Renew before paid expiry to continue the same subscription and original schedule without another charge now. If the site remains completed at expiry, the paused subscription ends without another cycle charge." : "The existing subscription will be checked before completion. An earlier cancellation cannot be undone; any remaining verified paid time is preserved."} No refund is issued. Authorized users can still view all records and attachments after paid access ends. Other sites are unaffected.</p>
      {preview && <>
        <p><strong>{preview.currentPeriodEnd ? `Current paid period ends: ${billingDate(preview.currentPeriodEnd)}.` : preview.effective ? "No current eligible paid period." : "This site has no subscription to renew."}</strong></p>
        {prepaidCoverageMessage(preview) && <p>{prepaidCoverageMessage(preview)}</p>}
        {preview.resumable && preview.effective && <p>If it stays completed, the paused subscription ends by the next unpaid billing date: {billingDate(preview.effective)}.</p>}
      </>}
      {busy && <p role="status">{attempted ? "Confirming billing pause and completion…" : "Checking this site's subscription…"}</p>}
      {error && <p className="error-message" role="alert">{error}</p>}
      <div className="form-actions">
        <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>Keep site open</Button>
        {error ? <Button disabled={busy} onClick={() => void check(attempted)}>Retry check</Button> :
          <Button disabled={busy || !preview} onClick={() => void check(true)}>Complete site</Button>}
      </div>
    </Modal>
  </>;
}

export function useCompletedSiteHolds(projects: WorkspaceProject[]) {
  const { supabase } = useStore();
  const completed = projects.filter(p => p.status === "completed");
  const ids = completed.map(p => p.id).sort().join(",");
  const [holds, setHolds] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!ids) return;
    let active = true;
    void supabase.from("site_subscription_holds").select("project_id,phase").in("project_id",ids.split(",")).then(({ data }) => { if (active) setHolds(Object.fromEntries((data ?? []).map(h => [h.project_id,h.phase]))); });
    return () => { active = false; };
  }, [ids, supabase]);
  return holds;
}
