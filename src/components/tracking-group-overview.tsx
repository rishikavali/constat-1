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
  type MetricStatistic,
} from "@/lib/tracking-group-statistics";
import { useStore } from "./store";
import { CloudDomainGate } from "./cloud-domain";
import { DateRange } from "./filters";
import { useKolkataToday, useSiteDateBoundary } from "./site-date-boundary";

const materialMetricIds = new Set([
  "steel",
  "cement",
  "fine-aggregate",
  "coarse-aggregate",
]);
const movementKeys = ["received", "consumed", "net"] as const;

function materialMovement(values: MetricStatistic[]) {
  const byUnit = new Map<
    string,
    Partial<Record<(typeof movementKeys)[number], MetricStatistic>>
  >();
  const other: MetricStatistic[] = [];
  for (const value of values) {
    const kind = movementKeys.find((key) => value.key === `${key}:${value.unit}`);
    if (!kind) {
      other.push(value);
      continue;
    }
    const row = byUnit.get(value.unit) ?? {};
    row[kind] = value;
    byUnit.set(value.unit, row);
  }
  return { rows: [...byUnit.entries()], other };
}

function StatisticValues({ values }: { values: MetricStatistic[] }) {
  return (
    <dl className="group-stat-values">
      {values.map((value) => (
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
  );
}

function MetricCard({
  projectId,
  item,
  from,
  to,
  materials,
}: {
  projectId: string;
  item: GroupMetric;
  from: string;
  to: string;
  materials: boolean;
}) {
  const { db } = useStore();
  const summary = useMemo(
    () => groupMetricStatistics(db, projectId, item, from, to),
    [db, projectId, item, from, to],
  );
  const movement =
    materials && materialMetricIds.has(item.id)
      ? materialMovement(summary.values)
      : { rows: [], other: summary.values };
  return (
    <Link className="tracking-workspace-group group-stat-card" href={item.href}>
      <h3>{item.label}</h3>
      {materials ? (
        !summary.count ? (
          <p className="hint">No records for this period.</p>
        ) : (
          <>
            {movement.rows.map(([unit, values]) => (
              <div className="material-movement-row" key={unit}>
                {movement.rows.length > 1 && (
                  <span className="material-movement-unit">{unit || "No unit"}</span>
                )}
                <dl className="material-movement-values">
                  {movementKeys.map((key) => {
                    const value = values[key];
                    return value ? (
                      <div key={key}>
                        <dt>{value.label}</dt>
                        <dd>
                          {value.value === null ? (
                            <span className="muted">No values</span>
                          ) : (
                            <>
                              {key === "net" && value.value > 0 ? "+" : ""}
                              {number(value.value)}{unit ? ` ${unit}` : ""}
                            </>
                          )}
                        </dd>
                      </div>
                    ) : null;
                  })}
                </dl>
              </div>
            ))}
            {movement.other.length > 0 && (
              <StatisticValues values={movement.other} />
            )}
            {!summary.values.length && (
              <p className="hint">Records available for this period.</p>
            )}
          </>
        )
      ) : !summary.count ? (
        <p className="hint">No records in this period.</p>
      ) : (
        <>
          {summary.values.length > 0 && <StatisticValues values={summary.values} />}
          <p className="hint">
            {number(summary.count, 0)}{" "}
            {summary.count === 1 ? "record" : "records"} · Latest{" "}
            {displayDate(summary.latest)}
          </p>
        </>
      )}
      {!materials && summary.note && <p className="hint">{summary.note}</p>}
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
  materials = false,
}: {
  projectId: string;
  items: GroupMetric[];
  empty: React.ReactNode;
  materials?: boolean;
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
  const content = (
    <>
      <div className="dashboard-toolbar">
        <h2 className="period-label">
          {materials
            ? "Selected period"
            : from === now && to === now
              ? "Today’s records"
              : "Selected period"}
          {!materials && (
            <span className="muted">
              · {db.projects.find((p) => p.id === projectId)?.name}
            </span>
          )}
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
      {materials && (
        <p className="materials-overview-note">
          Net movement is received minus consumed in this period. Units stay separate.
        </p>
      )}
      {active.length ? (
        <div className="tracking-workspace-groups group-summary-grid">
          {active.map((item) => (
            <CloudDomainGate key={item.id} domains={metricSummaryDomains(item)}>
              <MetricCard
                projectId={projectId}
                item={item}
                from={from}
                to={to}
                materials={materials}
              />
            </CloudDomainGate>
          ))}
        </div>
      ) : (
        empty
      )}
    </>
  );
  return materials ? <div className="materials-overview">{content}</div> : content;
}
