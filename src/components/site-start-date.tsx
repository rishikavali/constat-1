"use client";
import { useEffect, useState } from "react";
import { siteStartLabel, type SiteStartDate } from "@/lib/site-start-date";

export function useSiteStartDates(organizationId: string) {
  const [state, setState] = useState<{ company: string; dates: Record<string, SiteStartDate>; error: boolean }>({ company: "", dates: {}, error: false });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!organizationId) return;
    let active = true;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/sites/start-dates?organizationId=${encodeURIComponent(organizationId)}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error();
        const dates = await response.json();
        if (active) setState({ company: organizationId, dates, error: false });
      } catch { if (active) setState({ company: organizationId, dates: {}, error: true }); }
    }
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => { active = false; controller.abort(); window.clearInterval(timer); };
  }, [organizationId, retry]);
  return { dates: state.company === organizationId ? state.dates : {}, error: state.company === organizationId && state.error, retry: () => setRetry(n => n + 1) };
}

export function SiteStartDateText({ value, error = false }: { value?: SiteStartDate; error?: boolean }) {
  return <small className="cell-sub">Start date: {error ? "First-payment evidence unavailable" : siteStartLabel(value)}</small>;
}
