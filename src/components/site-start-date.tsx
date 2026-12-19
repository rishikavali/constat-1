"use client";
import { useEffect, useState } from "react";
import { isCalendarDay, kolkataDay } from "@/lib/dashboard-date-range";
import { displayDate } from "@/lib/format";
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

export function SiteSubscriptionDates({ reportingStart, firstPayment, retry }: {
  reportingStart?: string | null;
  firstPayment?: SiteStartDate;
  retry: () => void;
}) {
  const start = reportingStart && isCalendarDay(reportingStart) && reportingStart <= kolkataDay() ? displayDate(reportingStart) : null;
  const free = firstPayment?.status === "free";
  return <div className="site-subscription-summary">
    {(start || free) && <p><strong>Reporting start date</strong> · {start ?? "Not set"}</p>}
    {!free && <p><strong>First payment date</strong> · {siteStartLabel(firstPayment)}</p>}
    {start && firstPayment?.status === "verified" && <p className="muted">
      Reports begin on the first day of paid access. The first invoice may be paid on a different day.
    </p>}
    {firstPayment?.status === "missing" && <button type="button" className="text-link" onClick={retry}>Retry dates</button>}
  </div>;
}
