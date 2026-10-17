"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "./store";
import { Button } from "./ui";
import { SiteReadOnlyContext } from "./site-read-only";
import Link from "next/link";
import { siteBillingDisplay } from "@/lib/site-billing-display";
import { SiteBillingSummary } from "./site-billing-summary";
import { useSubscriptionDetails } from "./use-subscription-details";
import { onSiteAccessChanged } from "@/lib/site-access-refresh";
import { expireCachedSiteAccess, nextAccessCheck, renewalState, type SiteRenewalState } from "@/lib/site-renewal";

type Access = "history" | "completed" | "loading" | "legacy" | "covered" | "uncovered" | "expired" | "error" | "unavailable";

export function CloudBillingGate({
  projectId,
  showSubscriptionSummary = true,
  children,
}: {
  projectId: string;
  showSubscriptionSummary?: boolean;
  children: React.ReactNode;
}) {
  const { mode, supabase, role, refreshSiteData, selection } = useStore();
  const request = useRef(0);
  const previousAccess = useRef<{ projectId: string; access: string; canTrack: boolean } | null>(null);
  const [result, setResult] = useState<{ projectId: string; access: Access; renewal?: SiteRenewalState; checkFailed?: boolean }>({
    projectId: "",
    access: "loading",
  });
  const provider = useSubscriptionDetails(selection.companyId, projectId,
    mode === "supabase" && role === "Super Admin" && result.projectId === projectId && !!result.renewal?.requiresPayment);
  const check = useCallback(async (showLoading = false) => {
    const current = ++request.current;
    if (showLoading) setResult({ projectId, access: "loading" });
    try {
      const { data, error } = await supabase.rpc("project_renewal_status", {
        target_project_id: projectId,
      });
      if (current !== request.current) return;
      if (error?.code === "42501") {
        // A deleted site or revoked assignment is an authorization denial, not
        // a transient refresh failure. Never keep its cached history on screen.
        previousAccess.current = null;
        setResult({ projectId, access: "unavailable" });
        return;
      }
      if (error) throw new Error("Site access could not be checked.");
      const renewal = expireCachedSiteAccess(renewalState(data, projectId));
      if (!["history", "completed", "legacy", "covered", "uncovered", "expired"].includes(renewal.access ?? "")) {
        throw new Error("Site access could not be checked.");
      }
      const previous = previousAccess.current;
      if (previous?.projectId === projectId && (previous.access !== renewal.access || previous.canTrack !== renewal.canTrack)) refreshSiteData(projectId);
      previousAccess.current = { projectId, access: renewal.access!, canTrack: renewal.canTrack };
      setResult({ projectId, access: renewal.access as Access, renewal });
    } catch {
      if (current === request.current) setResult(previous => {
        // A failed refresh must not hide previously authorized history or keep
        // a cached write grant alive. Initial/other-site failures remain closed.
        if (previous.projectId === projectId && ["covered", "history", "completed"].includes(previous.access)) {
          return { ...previous, access: previous.access === "completed" ? "completed" : "history", checkFailed: true };
        }
        return { projectId, access: "error" };
      });
    }
  }, [projectId, supabase, refreshSiteData]);

  useEffect(() => {
    if (mode !== "supabase") return;
    let active = true;
    const requests = request;
    void Promise.resolve().then(() => {
      if (active) void check(true);
    });
    const onReturn = () => {
      if (document.visibilityState === "visible") void check();
    };
    const unsubscribe = onSiteAccessChanged(id => { if (id === projectId) void check(); });
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    const interval = window.setInterval(() => void check(), 60_000);
    return () => {
      active = false;
      unsubscribe();
      requests.current++;
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
      window.clearInterval(interval);
    };
  }, [check, mode, projectId]);

  useEffect(() => {
    if (result.projectId !== projectId || !result.renewal) return;
    const delay = nextAccessCheck(result.renewal);
    if (delay === null) return;
    const timer = window.setTimeout(() => {
      // Lock immediately, including closing open write forms, before awaiting
      // the network. Only the shared server check can restore paid operations.
      setResult(previous => {
        if (previous.projectId !== projectId || !previous.renewal) return previous;
        const renewal = expireCachedSiteAccess(previous.renewal);
        return renewal === previous.renewal ? previous : { ...previous, renewal, access: renewal.access as Access };
      });
      void check();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [check, projectId, result]);

  if (mode !== "supabase") return children;
  const access = result.projectId === projectId ? result.access : "loading";
  const display = result.renewal && result.projectId === projectId ? siteBillingDisplay(result.renewal, provider.details) : null;
  const notice = showSubscriptionSummary && display && <div className={`site-billing-banner${display.attention ? " info-note" : ""}`}>
    <SiteBillingSummary display={display} />
    {role === "Super Admin" ? <Link href={`/my-sites#subscription-${projectId}`}>{display.action}</Link>
      : display.attention && <span className="muted">Contact your company Super Admin.</span>}
  </div>;
  if (access === "completed" || access === "history") return <SiteReadOnlyContext.Provider value={true}>
    {result.checkFailed ? <div className="info-note" role="status"><p>Site access could not be refreshed. History remains available; changes are locked until access is confirmed.</p><Button variant="secondary" onClick={() => void check()}>Retry access check</Button></div> : notice}
    {children}
  </SiteReadOnlyContext.Provider>;
  if (access === "legacy" || access === "covered") return <>{notice}{children}</>;
  return (
    <div className="panel empty" role={access === "loading" ? "status" : "alert"}>
      {display && <>{notice}</>}
      {(!display || !showSubscriptionSummary) && <h2>
        {access === "loading" ? "Checking site access…" :
          access === "unavailable" ? "This site is no longer available" :
          access === "error" ? "Site access could not be checked" :
          access === "expired" ? "This site's paid access has ended" : "This site is pending payment"}
      </h2>}
      {access === "unavailable" && <Link href="/my-sites">Return to My Sites</Link>}
      {access === "error" && (
        <Button type="button" variant="secondary" onClick={() => void check(true)}>
          Try again
        </Button>
      )}
    </div>
  );
}
