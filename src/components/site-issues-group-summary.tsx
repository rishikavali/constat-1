"use client";

import { displayDate, inRange } from "@/lib/format";
import { withReportingPeriod } from "@/lib/reporting-period";
import type { GroupMetric } from "@/lib/tracking-group-statistics";
import { projectVersionedEntries } from "@/lib/versioned-tracking";
import { CloudDomainGate } from "./cloud-domain";
import { useReportingPeriod } from "./reporting-period";
import { useStore } from "./store";
import { SummaryRecordLink, SummaryRegisterHeading } from "./summary-register-link";

export function SiteIssuesGroupSummary({ projectId, item }: { projectId: string; item: GroupMetric }) {
  return <CloudDomainGate domains={["issues"]}><IssuesSummary projectId={projectId} item={item} /></CloudDomainGate>;
}

function IssuesSummary({ projectId, item }: { projectId: string; item: GroupMetric }) {
  const { db } = useStore();
  const { from, to, period, now } = useReportingPeriod();
  const recorded = projectVersionedEntries(db).issues.filter(row => row.projectId === projectId && inRange(row.date, from, to));
  const open = recorded.filter(row => row.status !== "Resolved")
    .toSorted((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));

  return <section className="work-log-summary-card site-operations-summary-card" aria-labelledby="site-issues-summary-heading">
    <SummaryRegisterHeading id="site-issues-summary-heading" label={item.label} href={withReportingPeriod(item.href, period)} chevron />
    <p className="site-issues-summary-counts">
      <span><strong>{recorded.length}</strong> recorded</span>
      <span><strong>{open.length}</strong> unresolved</span>
    </p>
    {open.length ? <div className="table-scroll"><table className="workspace-table">
      <thead><tr><th scope="col">Issue</th><th scope="col">Reported</th><th scope="col">Time open</th></tr></thead>
      <tbody>{open.map(issue => {
        const days = Math.max(0, (Date.parse(now) - Date.parse(issue.date)) / 86_400_000);
        return <tr key={issue.id}>
          <td><SummaryRecordLink href={withReportingPeriod(`${item.href}?issue=${encodeURIComponent(issue.id)}`, period)}>{issue.title}</SummaryRecordLink></td>
          <td data-table-column="date">{displayDate(issue.date)}</td>
          <td className="table-secondary">{days === 0 ? "Today" : `${days} ${days === 1 ? "day" : "days"}`}</td>
        </tr>;
      })}</tbody>
    </table></div> : <p className="hint">No open issues.</p>}
  </section>;
}
