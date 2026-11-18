"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { number } from "@/lib/format";
import { attendanceDayOverview, attendancePeriodOverview } from "@/lib/attendance-overview";
import { recordedFieldLabel } from "@/lib/custom-record-presentation";
import {
  activeGroupMetrics,
  groupMetricStatistics,
  metricSummaryDomains,
  type GroupMetric,
  type MetricStatistic,
} from "@/lib/tracking-group-statistics";
import { useStore } from "./store";
import { CloudDomainGate } from "./cloud-domain";
import { useReportingPeriod } from "./reporting-period";
import { hasActivitySummary } from "@/lib/tracking-group-navigation";
import { isWorkItem, workItemSummaryForRange, workItemUnit } from "@/lib/work-sheet";
import { OverviewInfo } from "./overview-info";

const materialMetricIds = new Set([
  "steel",
  "cement",
  "fine-aggregate",
  "coarse-aggregate",
]);
const movementKeys = ["received", "consumed", "net"] as const;
const standardGroupIds = new Set(["Machinery", "Attendance", "Materials", "Accounts", "Daily Work", "Site Operations"]);
type Summary = ReturnType<typeof groupMetricStatistics>;
type WorkItemSummary = ReturnType<typeof workItemSummaryForRange> & { configuredUnit: string };
type CardTotal = { key: string; label: string; values: MetricStatistic[] };

function groupedCardTotals(values: MetricStatistic[]): CardTotal[] {
  const grouped = new Map<string, CardTotal>();
  for (const value of values) {
    const key = value.fieldId ?? value.key;
    const total = grouped.get(key) ?? { key, label: value.label, values: [] };
    total.values.push(value);
    grouped.set(key, total);
  }
  return [...grouped.values()];
}

function CustomStatisticValues({ totals }: { totals: CardTotal[] }) {
  return (
    <dl className={`group-stat-values group-stat-values--${Math.min(totals.length, 3)} custom-group-stat-values`}>
      {totals.map((total) => {
        const recorded = total.values.filter((value) => value.value !== null);
        return (
          <div key={total.key}>
            <dt>{total.label}</dt>
            <dd>{recorded.length ? recorded.map((value) => (
              <span className="custom-total-unit-line" key={value.key}>
                {value.unit === "₹" ? `₹${number(value.value!)}`
                  : value.unit === "%" ? `${number(value.value!)}%`
                    : `${number(value.value!)}${value.unit ? ` ${value.unit}` : ""}`}
              </span>
            )) : <span className="muted">No values</span>}</dd>
          </div>
        );
      })}
    </dl>
  );
}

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

function cardGuidance(item: GroupMetric, summary: Summary, multiDay: boolean) {
  const notes: string[] = [];
  if (materialMetricIds.has(item.id))
    notes.push("Net movement is received minus consumed in this period. Units stay separate.");
  if (item.id === "machinery")
    notes.push("Figures count records added in this period (Asia/Kolkata), not the total fleet or machines used.");
  if (["employees", "non-technical-employees"].includes(item.id))
    notes.push("Figures count records added in this period (Asia/Kolkata), not total headcount or attendance.");
  if (["attendance", "labour"].includes(item.id))
    notes.push(multiDay
      ? "Range totals are person-days from saved entries; missing days are not zero."
      : "Figures show saved daily entries; missing records are not zero.");
  if (item.id === "issues")
    notes.push("Figures cover reports recorded in this period; unresolved means those reports remain open.");
  if (summary.note.startsWith("Standard summaries include compatible records"))
    notes.push("Standard summaries include compatible records only. Configured totals retain each version’s units.");
  return notes.join(" ");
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
  movementUnits = false,
}: {
  values: MetricStatistic[];
  inlineUnits?: boolean;
  movementUnits?: boolean;
}) {
  const valueUnit = (value: MetricStatistic) =>
    value.value === 1 && value.unit === "people"
      ? "person"
      : value.value === 1 && value.unit === "person-days"
        ? "person-day"
        : value.unit;
  return (
    <dl className={`group-stat-values group-stat-values--${Math.min(values.length, 3)}`}>
      {values.map((value) => (
        <div key={value.key}>
          <dt>
            {!inlineUnits && !movementUnits
              ? recordedFieldLabel({ name: value.label, unit: value.unit })
              : value.label}
          </dt>
          <dd>
            {value.value === null ? (
              <span className="muted">No values</span>
            ) : (
              movementUnits
                ? `${value.key.startsWith("net:") && value.value > 0 ? "+" : ""}${number(value.value)}${value.unit ? ` ${value.unit}` : ""}`
                : inlineUnits && value.unit === "₹"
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
  customGroup,
  multiDay,
  attendanceDay,
  workItemSummary,
}: {
  item: GroupMetric;
  summary: Summary;
  materials: boolean;
  customGroup: boolean;
  multiDay: boolean;
  attendanceDay?: ReturnType<typeof attendanceDayOverview>;
  workItemSummary?: WorkItemSummary;
}) {
  const [expanded, setExpanded] = useState(false);
  const totalsId = useId();
  const materialCard = materials || materialMetricIds.has(item.id);
  const listMetric = ["machinery", "employees", "non-technical-employees"].includes(item.id);
  const displayValues = listMetric && summary.count
    ? [{ key: "records-added", label: "Records added", unit: "", value: summary.count }, ...summary.values]
    : summary.values;
  const movement =
    materialCard
      ? materialMovement(summary.values)
      : { rows: [], other: summary.values };
  const guidance = cardGuidance(item, summary, multiDay);
  const customTotals = customGroup ? groupedCardTotals(summary.values) : [];
  return (
    <div className="tracking-workspace-group group-stat-card">
      {customGroup ? (
        <>
          <h3>{item.label}</h3>
          {customTotals.length ? (
            !summary.count ? (
              <p className="hint">No records for this period.</p>
            ) : (
              <div id={totalsId}>
                <CustomStatisticValues totals={expanded ? customTotals : customTotals.slice(0, 3)} />
              </div>
            )
          ) : (
            <CustomStatisticValues totals={[{ key: "records", label: "Records", values: [
              { key: "records", label: "Records", unit: "", value: summary.count },
            ] }]} />
          )}
          {summary.count > 0 && customTotals.length > 3 && (
            <button className="custom-group-totals-toggle" type="button"
              aria-expanded={expanded} aria-controls={totalsId}
              onClick={() => setExpanded((open) => !open)}>
              {expanded ? "Show less" : `Show ${customTotals.length - 3} more totals`}
            </button>
          )}
          <Link className="group-stat-records custom-group-records-link" href={item.href}
            aria-label={`View records for ${item.label}`}>
            View records <span aria-hidden="true">→</span>
          </Link>
        </>
      ) : (
      <Link className="group-stat-link" href={item.href}>
      <h3>{item.label}</h3>
      {materialCard ? (
        !summary.count ? (
          <p className="hint">{summary.note === "No transactions yet." ? summary.note : "No records for this period."}</p>
        ) : (
          <>
            {movement.rows.map(([unit, values]) => (
              <div className="material-movement-row" key={unit}>
                {movement.rows.length > 1 && (
                  <span className="material-movement-unit">{unit || "No unit"}</span>
                )}
                <StatisticValues
                  values={movementKeys
                    .map((key) => values[key])
                    .filter((value): value is MetricStatistic => Boolean(value))}
                  movementUnits
                />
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
      ) : attendanceDay ? (
        <div className="attendance-day-summary">
          {attendanceDay.eligible === 0 ? (
            <p>No employees to mark.</p>
          ) : attendanceDay.eligible !== null ? (
            <>
              <strong>{number(attendanceDay.marked, 0)} of {number(attendanceDay.eligible, 0)} marked</strong>
              <p>{number(attendanceDay.present, 0)} present · {number(attendanceDay.absent, 0)} absent · {number(attendanceDay.notMarked ?? 0, 0)} not marked</p>
            </>
          ) : (
            <p>{number(attendanceDay.present, 0)} present · {number(attendanceDay.absent, 0)} absent</p>
          )}
        </div>
      ) : item.id === "work-log" ? (
        <StatisticValues values={summary.values} inlineUnits />
      ) : workItemSummary ? (
        <dl className="group-stat-values group-stat-values--2">
          <div>
            <dt>Quantity executed</dt>
            <dd>{workItemSummary.totals.length ? workItemSummary.totals.map(({ unit, quantity }) => (
              <span className="work-item-quantity-line" key={unit}>
                {number(quantity)}{unit ? ` ${unit}` : ""}
              </span>
            )) : <>0{workItemSummary.configuredUnit ? ` ${workItemSummary.configuredUnit}` : ""}</>}</dd>
          </div>
          <div>
            <dt>Records</dt>
            <dd>{number(workItemSummary.records, 0)}</dd>
          </div>
        </dl>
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
        {item.id === "work-log" ? "Open Work Sheet" : item.id === "daily-work-notes" ? "Open Work Diary" : "View records"} <span aria-hidden="true">→</span>
      </span>
      </Link>
      )}
      {guidance && <OverviewInfo label={item.label}>{guidance}</OverviewInfo>}
    </div>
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
  const { db, role, trackingViewMetricIds, trackingMetricIds } = useStore();
  const { from, to, period } = useReportingPeriod();
  const multiDay = period.preset === "All time" || from !== to;
  const materials = groupId === "Materials";
  const customGroup = !standardGroupIds.has(groupId);
  const active = useMemo(() => activeGroupMetrics(db, items).filter(item => customGroup || hasActivitySummary(db, projectId, item.id)), [db, items, projectId, customGroup]);
  const summaries = useMemo(
    () => active.map((item) => {
      const definition = item.id.startsWith("custom:")
        ? db.customTrackingDefinitions.find(row => row.projectId === projectId && row.id === item.id.slice(7))
        : undefined;
      const workItemSummary = definition && isWorkItem(definition)
        ? { ...workItemSummaryForRange(definition, db.customTrackingEntries, from, to), configuredUnit: workItemUnit(definition) }
        : undefined;
      const summary = workItemSummary
        ? { values: [], count: workItemSummary.records, latest: "", note: "" }
        : groupMetricStatistics(db, projectId, item, from, to, trackingViewMetricIds ?? trackingMetricIds);
      if (item.id !== "attendance" || !multiDay) return { item, summary, workItemSummary };
      const attendance = attendancePeriodOverview(db, projectId, from, to);
      const standard: MetricStatistic[] = attendance.marked ? [
        { key: "present", label: "Present", unit: "", value: attendance.present },
        { key: "absent", label: "Absent", unit: "", value: attendance.absent },
        { key: "percentage", label: "Attendance", unit: "%", value: attendance.present / attendance.marked * 100 },
      ] : [];
      return {
        item,
        workItemSummary,
        summary: {
          ...summary,
          count: attendance.marked,
          values: [
            ...standard,
            ...summary.values.filter((value) => !["present", "absent", "percentage"].includes(value.key)),
          ],
        },
      };
    }),
    [active, db, projectId, from, to, multiDay, trackingViewMetricIds, trackingMetricIds],
  );
  const content = (
    <>
      {active.length ? (
        <div className="tracking-workspace-groups group-summary-grid">
          {summaries.map(({ item, summary, workItemSummary }) => (
            <CloudDomainGate key={item.id} domains={metricSummaryDomains(item)}>
              <MetricCard
                item={item}
                summary={summary}
                workItemSummary={workItemSummary}
                materials={materials}
                customGroup={customGroup}
                multiDay={multiDay}
                attendanceDay={item.id === "attendance" && !multiDay
                  ? attendanceDayOverview(
                      db,
                      projectId,
                      from,
                      role === "Super Admin" || Boolean(
                        trackingViewMetricIds?.includes("employees") &&
                        trackingViewMetricIds.includes("non-technical-employees"),
                      ),
                    )
                  : undefined}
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
