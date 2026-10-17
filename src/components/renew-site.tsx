"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { notifySiteAccessChanged } from "@/lib/site-access-refresh";
import { toast } from "sonner";
import { useStore } from "./store";
import { Button, Modal } from "./ui";
import { renewalMessage, renewalState, prepaidCoverageMessage, type SiteRenewalState } from "@/lib/site-renewal";

export function RenewSiteButton({ project }: { project: { id: string; name: string; organization_id: string } }) {
  const { role, refreshWorkspace, selectWorkspace } = useStore();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<SiteRenewalState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  async function renew(confirm: boolean) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError("");
    try {
      const response = await fetch(`/api/sites/${project.id}/renew`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationId: project.organization_id, confirm }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Site renewal could not be checked.");
      const result = renewalState(data, project.id);
      setState(result);
      if (confirm) {
        await refreshWorkspace();
        selectWorkspace(project.organization_id, project.id);
        notifySiteAccessChanged(project.id);
        if (result.canTrack) toast.success(renewalMessage(result));
        else toast.info(renewalMessage(result));
        setOpen(false);
        router.push(`/my-sites#subscription-${project.id}`);
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Site renewal could not be confirmed."); }
    finally { inFlight.current = false; setBusy(false); }
  }
  if (role !== "Super Admin") return null;
  return <>
    <Button role="menuitem" variant="secondary" onClick={() => { setOpen(true); setState(null); void renew(false); }}>Renew site</Button>
    <Modal open={open} onClose={() => { if (!busy) setOpen(false); }} title={`Renew ${project.name}?`} description="Reopen the same site and keep all its history.">
      <p>Renew before paid expiry to use the remaining paid time without another charge. A paused subscription resumes its original schedule; an already cancelled subscription is not restarted. After expiry, a new verified payment starts a new billing cycle. The inactive gap is not charged.</p>
      {state && <p>{renewalMessage(state)}</p>}
      {state && prepaidCoverageMessage(state) && <p>{prepaidCoverageMessage(state)}</p>}
      {busy && <p role="status">Checking this site’s access…</p>}
      {error && <p role="alert" className="error-message">{error}</p>}
      <div className="form-actions">
        <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>Keep completed</Button>
        {error && <Button variant="secondary" disabled={busy} onClick={() => void renew(false)}>Retry check</Button>}
        <Button disabled={busy || !state || !!error} onClick={() => void renew(true)}>{state?.renewalNeeded ? state.accessReason === "refund_review" || state.nextPeriodStart ? "Reopen read-only" : "Reopen and choose payment" : "Reopen site"}</Button>
      </div>
    </Modal>
  </>;
}
