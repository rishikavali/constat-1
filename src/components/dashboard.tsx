"use client";
import { SmartSelect } from "./smart-select";
import Link from "next/link";
import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowUpRight,
  Fuel,
  IndianRupee,
  Users,
  HardHat,
  UserCheck,
  UserX,
  Plus,
  Package,
} from "lucide-react";
import { OperationsOverview } from "./operations-overview";
import { useStore } from "./store";
import { configuredMaterialInventory } from "@/lib/versioned-tracking";
import { statistics } from "@/lib/statistics";
import { displayDate, money, number } from "@/lib/format";
import { boundedDashboardRange } from "@/lib/dashboard-date-range";

import { DateRange } from "./filters";
import { Badge, Button, PageHeading, Stat } from "./ui";
import {
  defaultMetricSummaries,
  defaultMetricLabel,
  materialMetricIds,
  type DefaultMetricId,
} from "@/lib/default-tracking";
import {
  siteTrackingWorkspace,
  trackingItems,
  workspaceTrackingItems,
} from "@/lib/tracking-workspace";
import { customMetricSummaries } from "@/lib/custom-tracking";
import type { CloudDomain } from "@/lib/supabase/operations";
import { dashboardPresence, dashboardTrend } from "@/lib/dashboard-presence";
import { useSiteDateBoundary, useKolkataToday } from "./site-date-boundary";
import { TodayOnSite } from "./today-on-site";
import { DashboardEmptySection } from "./dashboard-empty-section";

type DomainStatus = "loading" | "error" | "ready";

function DomainFeedback({
  domain,
  label,
  status,
}: {
  domain: CloudDomain;
  label: string;
  status: DomainStatus;
}) {
  const { cloudDomains, refreshCloudDomain } = useStore();
  if (status === "ready") return null;
  return (
    <div
      className={status === "error" ? "info-note" : "panel loading"}
      role={status === "error" ? "alert" : "status"}
    >
      <p>
        {status === "loading"
          ? `Loading ${label.toLowerCase()}…`
          : `${label} could not be loaded. ${cloudDomains[domain].error}`}
      </p>
      {status === "error" && (
        <Button
          type="button"
          variant="secondary"
          onClick={() => refreshCloudDomain(domain)}
        >
          Retry {label}
        </Button>
      )}
    </div>
  );
}
export function InventoryPage({ projectId }: { projectId: string }) {
  const { db } = useStore();
  return (
    <>
      <PageHeading
        title="Inventory"
        description="Current stock, calculated from every receipt and consumption record."
        action={
          <Link className="btn btn-primary" href="/materials">
            <Plus size={16} />
            Add transaction
          </Link>
        }
      />
      <Inventory projectId={projectId} />
      <div className="info-note">
        <Package size={18} />
        <p>
          Stock = total received − total consumed. Update stock by adding or
          editing transactions in the Material Log. Quantities in different
          units are never combined.
        </p>
      </div>
      <p className="hint">
        {db.transactions.filter((r) => r.projectId === projectId).length}{" "}
        material transactions in this project.
      </p>
    </>
  );
}
function Inventory({
  projectId,
  recordedOnly = false,
}: {
  projectId: string;
  recordedOnly?: boolean;
}) {
  const { db } = useStore();
  const rows = configuredMaterialInventory(db, projectId).filter(
    (row) => !recordedOnly || row.count > 0,
  );
  return (
    <div className="panel table-scroll">
      <table>
        <thead>
          <tr>
            <th>Material</th>
            <th>Received</th>
            <th>Consumed</th>
            <th>Available</th>
            <th>Unit</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.material}:${r.unit}`}>
              <td>
                <strong>
                  {defaultMetricLabel(
                    db,
                    projectId,
                    materialMetricIds[r.material],
                    r.material,
                  )}
                </strong>
              </td>
              <td>
                {!recordedOnly || r.received > 0 ? (
                  number(r.received)
                ) : (
                  <span aria-label="No receipt entries">—</span>
                )}
              </td>
              <td>
                {!recordedOnly || r.consumed > 0 ? (
                  number(r.consumed)
                ) : (
                  <span aria-label="No consumption entries">—</span>
                )}
              </td>
              <td>
                <strong>{number(r.available)}</strong>
              </td>
              <td className="muted">{r.unit || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Dashboard({ projectId }: { projectId: string }) {
  const {
    db,
    readOnly,
    mode,
    user,
    selection,
    cloudDomains,
    cloudDailyWork,
    refreshDailyWork,
    refreshCloudDomain,
  } = useStore();
  const now = useKolkataToday();
  const [range, setRange] = useState(() => ({ projectId, from: now, to: now }));
  const boundary = useSiteDateBoundary(
    projectId,
    mode,
    user?.id ?? "",
    selection.companyId,
  );
  const minimumDate = boundary.minimumDate;
  // Normalize every render before any calculation: restored ranges cannot bypass the boundary.
  const { from, to } = boundary.ready
    ? boundedDashboardRange(
        range.projectId === projectId ? range.from : now,
        range.projectId === projectId ? range.to : now,
        minimumDate,
        now,
      )
    : { from: now, to: now };
  const [dieselMode, setDieselMode] = useState("litres");
  const [workforceMode, setWorkforceMode] = useState("workforce");
  const s = useMemo(
    () => statistics(db, projectId, from, to),
    [db, projectId, from, to],
  );
  const stock = useMemo(
    () => configuredMaterialInventory(db, projectId),
    [db, projectId],
  );
  const customMetrics = useMemo(
    () => {
      const visibleItems = new Set(
        workspaceTrackingItems(db, projectId).map((item) => item.id),
      );
      return [
        ...customMetricSummaries(db, projectId, from, to).filter((metric) =>
          visibleItems.has(`custom:${metric.definition.id}`),
        ),
        ...defaultMetricSummaries(db, projectId, from, to),
      ];
    },
    [db, projectId, from, to],
  );
  const presence = useMemo(
    () => dashboardPresence(db, projectId, from, to),
    [db, projectId, from, to],
  );
  const trend = useMemo(
    () => dashboardTrend(s.trend, presence),
    [s.trend, presence],
  );
  const settings = siteTrackingWorkspace(db, projectId);
  const metricText = (id: DefaultMetricId, fallback: string, suffix = "") =>
    settings.defaultMetricOverrides?.some(
      (row) =>
        row.id === id &&
        row.name !== trackingItems.find((item) => item.id === id)?.label,
    )
      ? `${defaultMetricLabel(db, projectId, id)}${suffix ? ` · ${suffix}` : ""}`
      : fallback;
  const groupText = (id: string, fallback: string) =>
    settings.defaultGroupOverrides?.find((row) => row.id === id)?.name ??
    fallback;
  const multi = from !== to;
  const project = db.projects.find((p) => p.id === projectId);
  const daily = multi
    ? "Person-days in selected period"
    : "People on selected day";
  const statusFor = (domain: CloudDomain): DomainStatus => {
    if (mode !== "supabase") return "ready";
    const state = cloudDomains[domain];
    if (
      state.organizationId !== selection.companyId ||
      state.projectId !== projectId ||
      state.loading
    )
      return "loading";
    return state.error ? "error" : "ready";
  };
  const costsStatus = statusFor("costs");
  const workforceStatus = statusFor("workforce");
  const materialsStatus = statusFor("materials");
  const customStatus = statusFor("customTracking");
  const workStatus: DomainStatus =
    mode !== "supabase"
      ? "ready"
      : cloudDailyWork.organizationId !== selection.companyId ||
          cloudDailyWork.projectId !== projectId ||
          cloudDailyWork.loading
        ? "loading"
        : cloudDailyWork.error
          ? "error"
          : "ready";
  const todayPanel = readOnly ? null : (
    <TodayOnSite
      db={db}
      projectId={projectId}
      date={now}
      hasSiteRecords={presence.hasRecords}
      states={{
        costs: costsStatus,
        workforce: workforceStatus,
        materials: materialsStatus,
        customTracking: customStatus,
        issues: statusFor("issues"),
        dailyWork: workStatus,
      }}
      onRetry={(source) =>
        source === "dailyWork" ? refreshDailyWork() : refreshCloudDomain(source)
      }
    />
  );
  return (
    <>
      <div className="dashboard-heading">
        <PageHeading
          title="Site overview"
          description={`A clear picture of your site, all in one place.`}
          action={
            <div className="overview-status">
              <Badge>{project?.status ?? "Active"}</Badge>
            </div>
          }
        />
      </div>
      <div className="dashboard-toolbar">
        <h2 className="period-label">
          <span className="live-dot" />
          {from === now && to === now ? "Today’s activity" : "Selected period"}
          <span className="muted">· {project?.name}</span>
        </h2>
        <div className="dashboard-date-options" aria-busy={boundary.loading}>
          <DateRange
            key={projectId}
            bounded
            disabled={!boundary.ready}
            loading={boundary.showLoading}
            minimumDate={boundary.ready ? minimumDate : now}
            currentDay={now}
            compact
            summary
            from={from}
            to={to}
            onChange={(a, b) => {
              const next = boundedDashboardRange(a, b, minimumDate, now);
              setRange({ projectId, ...next });
            }}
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
      {from > to && (
        <p className="error-message">
          The start date must be before the end date.
        </p>
      )}
      {todayPanel}
      {db.defaultTrackingEntries.some(
        (entry) => entry.projectId === projectId,
      ) && (
        <p className="hint">
          Standard summaries use compatible field types and units. Other values
          remain in each metric’s history and selected numeric totals; units are
          never converted automatically.
        </p>
      )}
      {(presence.hasRecords ||
        customMetrics.some(
          (metric) => metric.key.startsWith("default:") && metric.count > 0,
        )) && (
        <>
          {(presence.diesel || presence.attendance || presence.labour) && (
            <div className="stats-grid dashboard-stats">
              {costsStatus === "ready" && presence.diesel && (
                <>
                  <Stat
                    label={metricText("diesel", "Diesel filled", "filled")}
                    value={
                      <>
                        {number(s.litres)} <em>L</em>
                      </>
                    }
                    detail="Filled into site machinery"
                    icon={<Fuel size={17} />}
                  />
                  <Stat
                    label={metricText("diesel", "Diesel cost", "cost")}
                    value={money(s.cost)}
                    detail={`${money(s.average)} average / L`}
                    icon={<IndianRupee size={17} />}
                  />
                </>
              )}
              {workforceStatus === "ready" && presence.attendance && (
                <>
                  <Stat
                    label={
                      multi ? "Employees present days" : "Employees present"
                    }
                    value={number(s.present)}
                    detail={`${number(s.percentage)}% attendance · ${s.employees} employees`}
                    icon={<UserCheck size={17} />}
                  />
                  <Stat
                    label={multi ? "Employees absent days" : "Employees absent"}
                    value={number(s.absent)}
                    detail="Based on saved attendance"
                    icon={<UserX size={17} />}
                  />
                </>
              )}
              {workforceStatus === "ready" && presence.labour && (
                <Stat
                  label={multi ? "Labour person-days" : "Labourers present"}
                  value={number(s.labourers)}
                  detail={daily}
                  icon={<HardHat size={17} />}
                />
              )}
              {workforceStatus === "ready" &&
                (presence.attendance || presence.labour) && (
                  <Stat
                    label={multi ? "Workforce person-days" : "Total workforce"}
                    value={number(s.workforce)}
                    detail="Employees present + labour"
                    icon={<Users size={17} />}
                  />
                )}
            </div>
          )}
          <DomainFeedback domain="costs" label="Costs" status={costsStatus} />
          <DomainFeedback
            domain="workforce"
            label="Workforce"
            status={workforceStatus}
          />
          {costsStatus === "ready" &&
          workforceStatus === "ready" &&
          !presence.diesel &&
          !presence.attendance &&
          !presence.labour ? (
            <DashboardEmptySection
              title="Daily activity"
              message="No diesel or attendance entries in this period."
              href={readOnly ? undefined : "/labour"}
              action={readOnly ? undefined : "Record labour"}
              illustration="employees"
            />
          ) : (
            <div className="dashboard-section-notes">
              {costsStatus === "ready" && !presence.diesel && (
                <p>
                  No diesel entries in this period.{" "}
                  <Link href="/diesel">Open diesel log</Link>
                </p>
              )}
              {workforceStatus === "ready" && !presence.attendance && (
                <p>
                  No employee attendance in this period.{" "}
                  <Link href="/attendance">Mark attendance</Link>
                </p>
              )}
              {workforceStatus === "ready" && !presence.labour && (
                <p>
                  No labour entries in this period.{" "}
                  <Link href="/labour">Record labour</Link>
                </p>
              )}
            </div>
          )}
          {customStatus !== "ready" ? (
            <DomainFeedback
              domain="customTracking"
              label="Custom Tracking"
              status={customStatus}
            />
          ) : customMetrics.length ? (
            <>
              <div className="section-heading custom-metrics-heading">
                <div>
                  <h2>
                    {customMetrics.some((metric) =>
                      metric.key.startsWith("default:"),
                    )
                      ? "Site metrics"
                      : "Custom site metrics"}
                  </h2>
                  <span>
                    Sum of recorded values · selected dashboard period
                  </span>
                </div>
                <Link href="/custom-tracking">
                  Manage tracking metrics <ArrowUpRight size={15} />
                </Link>
              </div>
              {customMetrics.some((metric) => metric.count > 0) && (
                <div className="stats-grid custom-metric-stats">
                  {customMetrics
                    .filter((metric) => metric.count > 0)
                    .map(({ key, label, unit, count, total }) => (
                      <Stat
                        key={key}
                        label={label}
                        value={
                          <>
                            {number(total)} {unit && <em>{unit}</em>}
                          </>
                        }
                        detail={`${count} ${count === 1 ? "entry" : "entries"} · sum · ${displayDate(from)}${from === to ? "" : ` – ${displayDate(to)}`}`}
                      />
                    ))}
                </div>
              )}
              {customMetrics.some((metric) => metric.count === 0) && (
                <p className="dashboard-section-notes">
                  No entries in this period for{" "}
                  {customMetrics
                    .filter((metric) => metric.count === 0)
                    .map((metric) => metric.label)
                    .join(", ")}
                  .
                </p>
              )}
            </>
          ) : null}
          <OperationsOverview projectId={projectId} from={from} to={to} />
          <div className="section-heading">
            <h2>{groupText("Materials", "Materials")} at a glance</h2>
            <Link href="/inventory">
              View inventory <ArrowUpRight size={15} />
            </Link>
          </div>
          {materialsStatus !== "ready" ? (
            <DomainFeedback
              domain="materials"
              label="Materials"
              status={materialsStatus}
            />
          ) : !presence.materials.size ? (
            <DashboardEmptySection
              title="Material records"
              message="No material receipts or consumption entries yet."
              href={readOnly ? undefined : "/materials"}
              action={readOnly ? undefined : "Add a material entry"}
              illustration="materials"
            />
          ) : !stock.some((row) => presence.materials.has(row.material)) ? (
            <DashboardEmptySection
              title="Material inventory"
              message="Stock calculation is unavailable for the current material templates. Their historical records are preserved."
              href="/custom-tracking"
              action="Manage Metrics"
            />
          ) : (
            <div className="stats-grid four stock-stats">
              {stock
                .filter((row) => presence.materials.has(row.material))
                .map((r) => (
                  <Stat
                    key={`${r.material}:${r.unit}`}
                    label={defaultMetricLabel(
                      db,
                      projectId,
                      materialMetricIds[r.material],
                      r.material,
                    )}
                    value={
                      <>
                        {number(r.available)} <em>{r.unit || "—"}</em>
                      </>
                    }
                    detail="Current stock · all dates"
                  />
                ))}
            </div>
          )}
          <div className="charts-grid dashboard-charts">
            {costsStatus !== "ready" ? (
              <DomainFeedback
                domain="costs"
                label="Costs"
                status={costsStatus}
              />
            ) : (
              <div className="panel chart-panel">
                <div className="chart-heading">
                  <div>
                    <h2>{metricText("diesel", "Diesel")} trend</h2>
                    <p>
                      {dieselMode === "cost"
                        ? "Refuelling cost in rupees"
                        : "Diesel filled in litres"}
                    </p>
                  </div>
                  <SmartSelect
                    aria-label="Diesel chart metric"
                    value={dieselMode}
                    onChange={(e) => setDieselMode(e.target.value)}
                  >
                    <option value="litres">Filled (L)</option>
                    <option value="cost">Cost (₹)</option>
                  </SmartSelect>
                </div>
                {!presence.diesel ? (
                  <p className="dashboard-chart-empty">
                    No diesel entries in this period.
                  </p>
                ) : (
                  <div className="chart">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={trend}
                        margin={{ top: 15, right: 14, left: -18, bottom: 0 }}
                      >
                        <CartesianGrid
                          vertical={false}
                          stroke="var(--chart-grid)"
                          strokeDasharray="3 3"
                        />
                        <XAxis
                          dataKey="date"
                          tickFormatter={displayDate}
                          axisLine={false}
                          tickLine={false}
                          fontSize={11}
                          minTickGap={24}
                        />
                        <YAxis
                          axisLine={false}
                          tickLine={false}
                          fontSize={11}
                        />
                        <Tooltip
                          labelFormatter={(v) => displayDate(String(v))}
                          formatter={(v) =>
                            dieselMode === "cost"
                              ? money(Number(v))
                              : `${number(Number(v))} L`
                          }
                        />
                        <Area
                          isAnimationActive={false}
                          name={
                            dieselMode === "cost"
                              ? "Diesel cost"
                              : "Diesel filled"
                          }
                          type="monotone"
                          dataKey={dieselMode}
                          stroke="var(--chart-primary)"
                          strokeWidth={2}
                          fill="var(--chart-grid)"
                          dot={{ r: 3, fill: "var(--chart-primary)" }}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            )}
            {workforceStatus !== "ready" ? (
              <DomainFeedback
                domain="workforce"
                label="Workforce"
                status={workforceStatus}
              />
            ) : (
              <div className="panel chart-panel">
                <div className="chart-heading">
                  <div>
                    <h2>{groupText("Attendance", "Workforce")} trend</h2>
                    <p>Daily attendance on site</p>
                  </div>
                  <SmartSelect
                    aria-label="Workforce chart metric"
                    value={workforceMode}
                    onChange={(e) => setWorkforceMode(e.target.value)}
                  >
                    <option value="workforce">Workforce</option>
                    <option value="technical">Employees</option>
                  </SmartSelect>
                </div>
                {!(workforceMode === "technical"
                  ? presence.attendance
                  : presence.attendance || presence.labour) ? (
                  <p className="dashboard-chart-empty">
                    {workforceMode === "technical"
                      ? "No employee attendance in this period."
                      : "No attendance or labour entries in this period."}
                  </p>
                ) : (
                  <>
                    <div className="chart">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={trend}
                          margin={{ top: 15, right: 14, left: -18, bottom: 0 }}
                        >
                          <CartesianGrid
                            vertical={false}
                            stroke="var(--chart-grid)"
                            strokeDasharray="3 3"
                          />
                          <XAxis
                            dataKey="date"
                            tickFormatter={displayDate}
                            axisLine={false}
                            tickLine={false}
                            fontSize={11}
                            minTickGap={24}
                          />
                          <YAxis
                            axisLine={false}
                            tickLine={false}
                            fontSize={11}
                            allowDecimals={false}
                          />
                          <Tooltip
                            labelFormatter={(v) => displayDate(String(v))}
                          />
                          <Bar
                            isAnimationActive={false}
                            dataKey="present"
                            name="Employees present"
                            fill="var(--chart-primary)"
                            radius={[3, 3, 0, 0]}
                            maxBarSize={38}
                          />
                          <Bar
                            isAnimationActive={false}
                            dataKey={
                              workforceMode === "technical"
                                ? "absent"
                                : "labour"
                            }
                            name={
                              workforceMode === "technical"
                                ? "Employees absent"
                                : "Labourers"
                            }
                            fill="var(--chart-secondary)"
                            radius={[3, 3, 0, 0]}
                            maxBarSize={38}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="chart-legend">
                      {presence.attendance && (
                        <span>
                          <i />
                          Employees present
                        </span>
                      )}
                      {(workforceMode === "technical"
                        ? presence.attendance
                        : presence.labour) && (
                        <span>
                          <i />
                          {workforceMode === "technical"
                            ? "Employees absent"
                            : "Labourers"}
                        </span>
                      )}
                    </div>
                    {workforceMode === "workforce" && s.workforce === 0 && (
                      <p className="dashboard-chart-empty">
                        Recorded workforce total is 0 in this period.
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
          {materialsStatus === "ready" &&
            presence.materials.size > 0 &&
            stock.some((row) => presence.materials.has(row.material)) && (
              <>
                <div className="section-heading">
                  <h2>Material inventory</h2>
                  <Link href="/materials">
                    Open material log <ArrowUpRight size={15} />
                  </Link>
                </div>
                <Inventory projectId={projectId} recordedOnly />
                <p className="hint">
                  — means no entries of that type. Stock uses all recorded
                  dates.
                </p>
              </>
            )}
        </>
      )}
    </>
  );
}
