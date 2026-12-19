"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BookText, ChevronLeft, ChevronRight, Package, Truck, Wallet } from "lucide-react";
import { dashboardReportHref, dailyRecordHref, reportLinkedDate } from "@/lib/daily-report-navigation";
import { displayDate } from "@/lib/format";
import { registerActivityOptions, registerActivityRows } from "@/lib/register-activity";
import type { CloudDomain } from "@/lib/supabase/operations";
import { replaceRegisterLocation, replaceRegisterQuery } from "./register-navigation";
import { useReportingPeriod } from "./reporting-period";
import { useStore } from "./store";
import { Button, IconTile, Modal } from "./ui";

const activityTitle = "Other registers with activity";
const activityDescription = "Each register with entries counts once, excluding attendance, labour counts, machinery usage and Work Diary shown separately on the card.";

const icons = {
  diesel: Truck, accounts: Wallet,
  cement: Package, steel: Package, "fine-aggregate": Package, "coarse-aggregate": Package, "store-usage": Package,
} as const;

export function useDashboardRegisterActivity(projectId: string, date: string) {
  const { db, mode, selection, trackingViewMetricIds, trackingMetricIds, cloudDomains, refreshCloudDomain } = useStore();
  const { ready, error, minimumDate, retry } = useReportingPeriod();
  const viewIds = trackingViewMetricIds ?? trackingMetricIds;
  const options = registerActivityOptions(db, projectId, viewIds);
  const domains = new Set<CloudDomain>(["customTracking", ...options.flatMap(option => option.domains)]);
  const scoped = mode === "supabase" ? [...domains].map(domain => cloudDomains[domain]) : [];
  const loading = (!ready && !error) || scoped.some(state => !state || state.loading ||
    state.projectId !== projectId || state.organizationId !== selection.companyId);
  const failed = Boolean(error) || scoped.some(state => state?.projectId === projectId &&
    state.organizationId === selection.companyId && state.error);
  const rows = loading || failed || minimumDate && date < minimumDate
    ? [] : registerActivityRows({ db, projectId, viewIds }, date, options);
  return { rows, loading, failed, retry: () => {
    if (error) retry();
    for (const domain of domains) {
      if (cloudDomains[domain]?.error) refreshCloudDomain(domain);
    }
  } };
}

export function DashboardRegisterActivity({ projectId, date, activity }: {
  projectId: string;
  date: string;
  activity: ReturnType<typeof useDashboardRegisterActivity>;
}) {
  const { rows, loading, failed, retry } = activity;
  const params = useSearchParams();
  const open = params.get("registerActivity") === "1" && reportLinkedDate(params, projectId) === date;

  return <>
    <Button type="button" variant="secondary" className="register-activity-trigger" aria-haspopup="dialog"
      onClick={() => replaceRegisterLocation(dashboardReportHref(projectId, date, "/dashboard", true))}>
      <BookText size={16} aria-hidden="true" />
      <span>{activityTitle}</span>
      <span className="register-activity-count" aria-live="polite">{failed ? "—" : loading ? "…" : rows.length}</span>
    </Button>
    {open && <Modal open title={activityTitle} description={`${displayDate(date)} · ${activityDescription}`}
      onClose={() => replaceRegisterQuery(query => query.delete("registerActivity"))}>
      {failed ? <div className="info-note" role="alert">
        <p>Register activity could not be loaded.</p>
        <Button variant="secondary" onClick={retry}>Retry</Button>
      </div> : loading ? <p className="hint" role="status">Loading register activity…</p>
        : !rows.length ? <p className="hint">No other registers have entries for this day.</p>
          : <ul className="register-activity-list">{rows.map(row => {
            const Icon = icons[row.id as keyof typeof icons] ?? BookText;
            return <li key={row.id}><Link
              href={dailyRecordHref(row.path, projectId, date, { ...row.query, registerActivity: "1" })}>
              <IconTile small><Icon size={16} /></IconTile>
              <strong>{row.title}</strong>
              <span>{row.entries} {row.entries === 1 ? "entry" : "entries"}</span>
              <ChevronRight size={14} aria-hidden="true" />
            </Link></li>;
          })}</ul>}
    </Modal>}
  </>;
}

export function RegisterActivityBackLink({ projectId }: { projectId: string }) {
  const params = useSearchParams();
  const date = reportLinkedDate(params, projectId);
  return params.get("registerActivity") === "1" && date
    ? <Link className="register-activity-back daily-report-text-link" href={dashboardReportHref(projectId, date, "/dashboard", true)}>
      <ChevronLeft size={14} aria-hidden="true" />Back to register activity
    </Link>
    : null;
}
