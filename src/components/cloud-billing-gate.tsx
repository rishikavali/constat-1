"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "./store";
import { Button } from "./ui";
import { SiteReadOnlyContext } from "./site-read-only";
import Link from "next/link";
import { renewalMessage, renewalState, type SiteRenewalState } from "@/lib/site-renewal";

type Access = "history" | "completed" | "loading" | "legacy" | "covered" | "uncovered" | "expired" | "error";

export function CloudBillingGate({
  projectId,
  children,
}: {
  projectId: string;
  children: React.ReactNode;
}) {
  const { mode, supabase, role } = useStore();
  const request = useRef(0);
  const [result, setResult] = useState<{ projectId: string; access: Access; renewal?: SiteRenewalState }>({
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
      if (error) throw new Error("Site access could not be checked.");
      const renewal = renewalState(data, projectId);
      if (!["history", "completed", "legacy", "covered", "uncovered", "expired"].includes(renewal.access ?? "")) {
        throw new Error("Site access could not be checked.");
      }
      setResult({ projectId, access: renewal.access as Access, renewal });
    } catch {
      if (current === request.current) setResult({ projectId, access: "error" });
    }
  }, [projectId, supabase]);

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
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    const interval = window.setInterval(() => void check(), 60_000);
    return () => {
      active = false;
      requests.current++;
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
      window.clearInterval(interval);
    };
  }, [check, mode]);

  useEffect(() => {
    if (result.projectId !== projectId || !result.renewal?.reopened || !result.renewal.periodEnd) return;
    const remaining = Date.parse(result.renewal.periodEnd) - Date.now();
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => void check(), Math.min(remaining + 50, 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [check, projectId, result]);

  if (mode !== "supabase") return children;
  const access = result.projectId === projectId ? result.access : "loading";
  if (access === "completed") return <SiteReadOnlyContext.Provider value={true}><p className="info-note" role="status">Completed site · Read-only history. Records and attachments remain available after paid access ends.</p>{children}</SiteReadOnlyContext.Provider>;
  const renewalLink = role === "Super Admin" ? <Link href={`/projects#subscription-${projectId}`}>Renew / payment options</Link> : <span>Contact your company Super Admin to renew.</span>;
  if (access === "history") return <SiteReadOnlyContext.Provider value={true}><div className="info-note" role="status"><p>Paid access has ended or is unavailable. This site remains open for read-only history; new tracking requires a verified renewal payment.</p>{renewalLink}</div>{children}</SiteReadOnlyContext.Provider>;
  if (access === "legacy" || access === "covered") return <>{result.renewal?.reopened && <div className="info-note" role="status"><p>{renewalMessage(result.renewal)}</p>{renewalLink}</div>}{children}</>;
  return (
    <div className="panel empty" role={access === "loading" ? "status" : "alert"}>
      <h2>
        {access === "loading" ? "Checking site access…" :
          access === "error" ? "Site access could not be checked" :
          access === "expired" ? "This site's paid access has ended" : "This site is pending payment"}
      </h2>
      {access === "uncovered" && <p>Your company Super Admin can continue this site’s checkout from Projects. Only a verified captured payment unlocks it.</p>}
      {access === "expired" && <p>Contact your company Super Admin about the paid period.</p>}
      {access === "error" && (
        <Button type="button" variant="secondary" onClick={() => void check(true)}>
          Try again
        </Button>
      )}
    </div>
  );
}
