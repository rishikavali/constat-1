"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { boundedDashboardRange } from "@/lib/dashboard-date-range";
import { number } from "@/lib/format";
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
type Summary = ReturnType<typeof groupMetricStatistics>;

function presentedValues(item: GroupMetric, values: MetricStatistic[], multiDay: boolean) {
  if (item.id === "attendance")
    return values.map((value) =>
      value.key === "present" || value.key === "absent"
        ? {
            ...value,
            label: value.key === "present" ? "Employees present" : "Employees absent",
            unit: multiDay ? "person-days" : "people",
          }
        : value.key === "percentage"
          ? { ...value, label: "Attendance of marked employees" }
          : value,
    );
  if (item.id === "labour")
    return values.map((value) =>
      value.key === "count"
        ? { ...value, label: "Labour recorded", unit: multiDay ? "person-days" : "people" }
        : value,
    );
  return values;
}

function groupContext(groupId: string, items: GroupMetric[], multiDay: boolean, summaries: Summary[]) {
  const ids = new Set(items.map((item) => item.id));
  const notes: string[] = [];
  if (groupId === "Materials")
    return ["Net movement is received minus consumed in this period. Units stay separate."];
  if ([...materialMetricIds].some((id) => ids.has(id)))
    notes.push("Net movement is received minus consumed in this period. Units stay separate.");
  if (ids.has("machinery"))
    notes.push("Machinery list figures count records added in this period (Asia/Kolkata), not the total fleet or machines used.");
  if (["employees", "non-technical-employees"].some((id) => ids.has(id)))
    notes.push("Employee list figures count records added in this period (Asia/Kolkata), not total headcount or attendance.");
  if (["attendance", "labour"].some((id) => ids.has(id)))
    notes.push(multiDay
      ? "Attendance and labour totals for a range are person-days from saved entries; missing days are not zero."
      : "Attendance and labour show saved daily entries; missing records are not zero.");
  if (ids.has("issues"))
    notes.push("Issue figures cover reports recorded in this period; unresolved means those reports remain open.");
  if (summaries.some((summary) => summary.note.startsWith("Standard summaries include compatible records")))
    notes.push("Standard summaries include compatible records only. Configured totals retain each version’s units.");
  return notes;
}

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

function StatisticValues({
  values,
  inlineUnits = false,
}: {
  values: MetricStatistic[];
  inlineUnits?: boolean;
}) {
  const valueUnit = (value: MetricStatistic) =>
    value.value === 1 && value.unit === "people"
      ? "person"
      : value.value === 1 && value.unit === "person-days"
        ? "person-day"
        : value.unit;
  return (
    <dl className="group-stat-values">
      {values.map((value) => (
        <div key={value.key}>
          <dt>
            {value.label}
            {!inlineUnits && value.unit ? ` (${value.unit})` : ""}
          </dt>
          <dd>
            {value.value === null ? (
              <span className="muted">No values</span>
            ) : (
              inlineUnits && value.unit === "₹"
                ? `₹${number(value.value)}`
                : inlineUnits && value.unit === "%"
                  ? `${number(value.value)}%`
                  : `${number(value.value)}${inlineUnits && value.unit ? ` ${valueUnit(value)}` : ""}`
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function MetricCard({
  item,
  summary,
  materials,
  multiDay,
}: {
  item: GroupMetric;
  summary: Summary;
  materials: boolean;
  multiDay: boolean;
}) {
  const materialCard = materials || materialMetricIds.has(item.id);
  const listMetric = ["machinery", "employees", "non-technical-employees"].includes(item.id);
  const displayValues = listMetric && summary.count
    ? [{ key: "records-added", label: "Records added", unit: "", value: summary.count }, ...summary.values]
    : summary.values;
  const movement =
    materialMetricIds.has(item.id)
      ? materialMovement(summary.values)
      : { rows: [], other: summary.values };
  return (
    <Link className="tracking-workspace-group group-stat-card" href={item.href}>
      <h3>{item.label}</h3>
      {materialCard ? (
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
        <p className="hint">No records for this period.</p>
      ) : (
        <>
          {displayValues.length > 0 ? (
            <StatisticValues
              values={presentedValues(item, displayValues, multiDay)}
              inlineUnits
            />
          ) : (
            <p className="hint">
              {number(summary.count, 0)} {summary.count === 1 ? "record" : "records"} in this period.
            </p>
          )}
        </>
      )}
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
  groupId,
}: {
  projectId: string;
  items: GroupMetric[];
  empty: React.ReactNode;
  groupId: string;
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
  const materials = groupId === "Materials";
  const active = useMemo(() => activeGroupMetrics(db, items), [db, items]);
  const summaries = useMemo(
    () => active.map((item) => ({ item, summary: groupMetricStatistics(db, projectId, item, from, to) })),
    [active, db, projectId, from, to],
  );
  const notes = groupContext(groupId, active, from !== to, summaries.map(({ summary }) => summary));
  const content = (
    <>
      <div className="dashboard-toolbar">
        <h2 className="period-label">
          Selected period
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
      {notes.map((note) => <p className="group-overview-note" key={note}>{note}</p>)}
      {active.length ? (
        <div className="tracking-workspace-groups group-summary-grid">
          {summaries.map(({ item, summary }) => (
            <CloudDomainGate key={item.id} domains={metricSummaryDomains(item)}>
              <MetricCard
                item={item}
                summary={summary}
                materials={materials}
                multiDay={from !== to}
              />
            </CloudDomainGate>
          ))}
        </div>
      ) : (
        empty
      )}
    </>
  );
  return (
    <div className={`group-overview${materials ? " materials-overview" : ""}`}>
      {content}
    </div>
  );
}
