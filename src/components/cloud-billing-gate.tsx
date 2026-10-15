"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useStore } from "./store";
import { Button } from "./ui";
import { SiteReadOnlyContext } from "./site-read-only";

type Access = "completed" | "loading" | "legacy" | "covered" | "uncovered" | "expired" | "error";

export function CloudBillingGate({
  projectId,
  children,
}: {
  projectId: string;
  children: React.ReactNode;
}) {
  const { mode, supabase } = useStore();
  const request = useRef(0);
  const [result, setResult] = useState<{ projectId: string; access: Access }>({
    projectId: "",
    access: "loading",
  });
  const check = useCallback(async (showLoading = false) => {
    const current = ++request.current;
    if (showLoading) setResult({ projectId, access: "loading" });
    try {
      const { data, error } = await supabase.rpc("project_billing_access_status", {
        target_project_id: projectId,
      });
      if (current !== request.current) return;
      if (error || !["completed", "legacy", "covered", "uncovered", "expired"].includes(data ?? "")) {
        throw new Error("Site access could not be checked.");
      }
      setResult({ projectId, access: data as Access });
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

  if (mode !== "supabase") return children;
  const access = result.projectId === projectId ? result.access : "loading";
  if (access === "completed") return <SiteReadOnlyContext.Provider value={true}><p className="info-note" role="status">Completed site · Read-only history. Records and attachments remain available after paid access ends.</p>{children}</SiteReadOnlyContext.Provider>;
  if (access === "legacy" || access === "covered") return children;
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
