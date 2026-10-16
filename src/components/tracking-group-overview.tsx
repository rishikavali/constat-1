"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { boundedDashboardRange } from "@/lib/dashboard-date-range";
import { displayDate, number } from "@/lib/format";
import {
  activeGroupMetrics,
  groupMetricStatistics,
  metricSummaryDomains,
  type GroupMetric,
} from "@/lib/tracking-group-statistics";
import { useStore } from "./store";
import { CloudDomainGate } from "./cloud-domain";
import { DateRange } from "./filters";
import { useKolkataToday, useSiteDateBoundary } from "./site-date-boundary";

function MetricCard({
  projectId,
  item,
  from,
  to,
}: {
  projectId: string;
  item: GroupMetric;
  from: string;
  to: string;
}) {
  const { db } = useStore();
  const summary = useMemo(
    () => groupMetricStatistics(db, projectId, item, from, to),
    [db, projectId, item, from, to],
  );
  return (
    <Link className="tracking-workspace-group group-stat-card" href={item.href}>
      <h3>{item.label}</h3>
      {!summary.count ? (
        <p className="hint">No records in this period.</p>
      ) : (
        <>
          {summary.values.length > 0 && (
            <dl className="group-stat-values">
              {summary.values.map((value) => (
                <div key={value.key}>
                  <dt>
                    {value.label}
                    {value.unit ? ` (${value.unit})` : ""}
                  </dt>
                  <dd>
                    {value.value === null ? (
                      <span className="muted">No values</span>
                    ) : (
                      number(value.value)
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <p className="hint">
            {number(summary.count, 0)}{" "}
            {summary.count === 1 ? "record" : "records"} · Latest{" "}
            {displayDate(summary.latest)}
          </p>
        </>
      )}
      {summary.note && <p className="hint">{summary.note}</p>}
      <span className="group-stat-records">
        View records <span aria-hidden="true">→</span>
      </span>
    </Link>
  );
}

export function TrackingGroupOverview({
  projectId,
  items,
  empty,
}: {
  projectId: string;
  items: GroupMetric[];
  empty: React.ReactNode;
}) {
  const { db, mode, user, selection } = useStore();
  const now = useKolkataToday();
  const [range, setRange] = useState(() => ({ projectId, from: now, to: now }));
  const boundary = useSiteDateBoundary(
    projectId,
    mode,
    user?.id ?? "",
    selection.companyId,
  );
  const { from, to } = boundary.ready
    ? boundedDashboardRange(
        range.projectId === projectId ? range.from : now,
        range.projectId === projectId ? range.to : now,
        boundary.minimumDate,
        now,
      )
    : { from: now, to: now };
  const active = activeGroupMetrics(db, items);
  return (
    <>
      <div className="dashboard-toolbar">
        <h2 className="period-label">
          {from === now && to === now ? "Today’s records" : "Selected period"}
          <span className="muted">
            · {db.projects.find((p) => p.id === projectId)?.name}
          </span>
        </h2>
        <div className="dashboard-date-options" aria-busy={boundary.loading}>
          <DateRange
            key={projectId}
            bounded
            compact
            summary
            from={from}
            to={to}
            currentDay={now}
            minimumDate={boundary.ready ? boundary.minimumDate : now}
            disabled={!boundary.ready}
            loading={boundary.showLoading}
            onChange={(a, b) =>
              setRange({
                projectId,
                ...boundedDashboardRange(a, b, boundary.minimumDate, now),
              })
            }
          />
          {boundary.error && (
            <div className="dashboard-date-status" role="alert">
              <span>
                Date options could not be loaded. Today is still available.
              </span>
              <button
                type="button"
                className="text-link"
                onClick={boundary.retry}
              >
                Retry date options
              </button>
            </div>
          )}
        </div>
      </div>
      {active.length ? (
        <div className="tracking-workspace-groups group-summary-grid">
          {active.map((item) => (
            <CloudDomainGate key={item.id} domains={metricSummaryDomains(item)}>
              <MetricCard
                projectId={projectId}
                item={item}
                from={from}
                to={to}
              />
            </CloudDomainGate>
          ))}
        </div>
      ) : (
        empty
      )}
    </>
  );
}
