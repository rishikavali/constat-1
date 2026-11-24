"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "./store";
import { Button } from "./ui";
import { SiteReadOnlyContext } from "./site-read-only";
import Link from "next/link";
import { onSiteAccessChanged } from "@/lib/site-access-refresh";
import { acceptSiteDateBoundary, loadSiteDateBoundary } from "./site-date-boundary";
import { expireCachedSiteAccess, nextAccessCheck, renewalState, type SiteRenewalState } from "@/lib/site-renewal";

type Access = "history" | "completed" | "loading" | "legacy" | "covered" | "uncovered" | "expired" | "error" | "unavailable";

export function CloudBillingGate({
  projectId,
  children,
}: {
  projectId: string;
  children: React.ReactNode;
}) {
  const { mode, supabase, refreshSiteData, user, selection, role } = useStore();
  const actorId = user?.id ?? "";
  const companyId = selection.companyId;
  const request = useRef(0);
  const previousAccess = useRef<{ projectId: string; access: string; canTrack: boolean } | null>(null);
  const [result, setResult] = useState<{ projectId: string; access: Access; renewal?: SiteRenewalState; checkFailed?: boolean }>({
    projectId: "",
    access: "loading",
  });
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
      if (["history", "completed", "legacy", "covered"].includes(renewal.access ?? "")) {
        // The access RPC now includes the same verified reporting start. Older
        // database deployments can still use the original authenticated route.
        if (!acceptSiteDateBoundary(actorId, companyId, projectId, renewal.reportingStart))
          void loadSiteDateBoundary(actorId, companyId, projectId);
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
  }, [projectId, supabase, refreshSiteData, actorId, companyId]);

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
  const restricted = result.projectId === projectId ? result.renewal : undefined;
  const subscriptionSite = encodeURIComponent(projectId);
  const subscriptionHref = `/my-sites?subscription=${subscriptionSite}#subscription-${subscriptionSite}`;
  const readOnlyMessage = access === "completed"
    ? "This site is complete. Records are view-only until it is reopened."
    : restricted?.deleting
      ? "Site deletion is pending. Records are view-only."
      : restricted?.accessReason === "refund_review"
        ? "Payment review restricts this site. Records are view-only."
        : restricted?.nextPeriodStart
          ? "Paid access has not begun. Records are view-only."
          : restricted?.accessReason === "no_current_period"
            ? "This site has no current paid access. It is read-only, and saved records remain available."
          : "This site is read-only. Historical records remain available.";
  if (access === "completed" || access === "history") return <SiteReadOnlyContext.Provider value={true}>
    {result.checkFailed ? <div className="info-note site-access-note" role="status"><p>Site access could not be refreshed. History remains available; changes are locked until access is confirmed.</p><Button variant="secondary" onClick={() => void check()}>Retry access check</Button></div>
      : <div className="info-note site-access-note" role="status">{readOnlyMessage}{" "}
        {role === "Super Admin" ? <Link href={subscriptionHref}>
          {restricted?.accessReason === "no_current_period" ? "Review renewal" : "Review site access"}
        </Link> : <span>Contact your administrator to review access.</span>}</div>}
    {children}
  </SiteReadOnlyContext.Provider>;
  if (access === "legacy" || access === "covered") return children;
  return (
    <div className="panel empty" role={access === "loading" ? "status" : "alert"}>
      <h2>
        {access === "loading" ? "Checking site access…" :
          access === "unavailable" ? "This site is no longer available" :
          access === "error" ? "Site access could not be checked" :
          access === "expired" ? "This site's paid access has ended" : "This site is pending payment"}
      </h2>
      {access === "unavailable" && <Link href="/my-sites">Return to My Sites</Link>}
      {access === "expired" && <p>This site is read-only until renewal is verified.</p>}
      {(access === "expired" || access === "uncovered") && (role === "Super Admin"
        ? <Link href={subscriptionHref}>{access === "expired" ? "Review renewal" : "Review subscription"}</Link>
        : <p>Contact your administrator to review this site’s subscription.</p>)}
      {access === "error" && (
        <Button type="button" variant="secondary" onClick={() => void check(true)}>
          Try again
        </Button>
      )}
    </div>
  );
}
