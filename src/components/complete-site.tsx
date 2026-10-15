"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useStore } from "./store";
import { Button, Modal } from "./ui";
import { RenewSiteButton } from "./renew-site";
import { SiteStartDateText } from "./site-start-date";
import type { SiteStartDate } from "@/lib/site-start-date";

export function CompleteSiteButton({ project }: { project: { id: string; name: string; organization_id: string } }) {
  const { role, refreshWorkspace } = useStore();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ effective: string | null } | null>(null);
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
      if (data.completed) { await refreshWorkspace(); setOpen(false); }
      else setPreview(data);
    } catch (e) { setError(e instanceof Error ? e.message : "Completion could not be confirmed."); }
    finally { setBusy(false); }
  }
  if (role !== "Super Admin") return null;
  return <>
    <Button variant="secondary" onClick={() => { setOpen(true); setPreview(null); setAttempted(false); void check(false); }}>Complete site</Button>
    <Modal open={open} onClose={() => { if (!busy) setOpen(false); }} title={`Complete ${project.name}?`} description="Stops new tracking and preserves this site's history.">
      <p>Completing this site makes its records and configuration read-only. Renewal stops at the end of its current billing cycle; no refund is issued. Authorized users can still view all records and attachments after paid access ends. Other sites are unaffected.</p>
      {preview && <p><strong>{preview.effective ? `Renewal stops: ${new Date(preview.effective).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST.` : "This site has no subscription to renew."}</strong></p>}
      {busy && <p role="status">{attempted ? "Confirming cancellation and completion…" : "Checking this site's subscription…"}</p>}
      {error && <p className="error-message" role="alert">{error}</p>}
      <div className="form-actions">
        <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>Keep site open</Button>
        {error ? <Button disabled={busy} onClick={() => void check(attempted)}>Retry check</Button> :
          <Button disabled={busy || !preview} onClick={() => void check(true)}>Complete site and stop renewal</Button>}
      </div>
    </Modal>
  </>;
}

export function CompletedSites({ projects, startDates = {}, dateError: startDateError = false }: { projects: Array<{ id: string; name: string; organization_id: string; status: string }>; startDates?: Record<string, SiteStartDate>; dateError?: boolean }) {
  const { selectWorkspace, supabase } = useStore();
  const completed = projects.filter(p => p.status === "completed");
  const ids = completed.map(p => p.id).sort().join(",");
  const [dates, setDates] = useState<Record<string, string | null>>({});
  const [dateError, setDateError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!ids) return;
    let active = true;
    void supabase.from("project_completions").select("project_id,renewal_stops_at").in("project_id", ids.split(",")).then(({data,error}) => {
      if (!active) return;
      setDateError(!!error);
      if (!error) setDates(Object.fromEntries((data ?? []).map(row => [row.project_id,row.renewal_stops_at])));
    });
    return () => { active = false; };
  }, [ids, supabase, retry]);
  return <section className="content-section" aria-label="Completed sites">
    <h2>Completed sites</h2>
    {!completed.length ? <p className="muted">Completed sites will appear here with read-only access to their history.</p> :
      completed.map(p => <div className="section-heading" key={p.id}><div><strong>{p.name}</strong><SiteStartDateText value={startDates[p.id]} error={startDateError} /><p className="muted">Read-only history{p.id in dates ? dates[p.id] ? ` · Renewal stops ${new Date(dates[p.id]!).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST` : " · No subscription to renew" : " · Loading cancellation date…"}</p></div>
        <div className="form-actions">
          <Link className="btn btn-secondary" href="/dashboard" onClick={() => selectWorkspace(p.organization_id, p.id)}>View history</Link>
          <RenewSiteButton project={p} />
        </div>
      </div>)}
    {dateError && <p role="alert">Cancellation dates could not be loaded. <Button variant="secondary" onClick={() => setRetry(n => n + 1)}>Retry</Button></p>}
  </section>;
}
