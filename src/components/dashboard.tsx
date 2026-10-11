"use client";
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
import { inventory, statistics } from "@/lib/statistics";
import { displayDate, money, number, today } from "@/lib/format";
import { units } from "@/lib/models";
import { DateRange } from "./filters";
import { Badge, Button, PageHeading, Stat } from "./ui";
import { customMetricSummaries } from "@/lib/custom-tracking";
import type { CloudDomain } from "@/lib/supabase/operations";
import { dashboardPresence, dashboardTrend } from "@/lib/dashboard-presence";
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
  const entries = db.transactions.filter((row) => row.projectId === projectId);
  const rows = inventory(db, projectId).filter(
    (row) =>
      !recordedOnly || entries.some((entry) => entry.material === row.material),
  );
  const hasType = (material: string, type: string) =>
    entries.some((entry) => entry.material === material && entry.type === type);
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
            <tr key={r.material}>
              <td>
                <strong>{r.material}</strong>
              </td>
              <td>
                {!recordedOnly || hasType(r.material, "Received") ? (
                  number(r.received)
                ) : (
                  <span aria-label="No receipt entries">—</span>
                )}
              </td>
              <td>
                {!recordedOnly || hasType(r.material, "Consumed") ? (
                  number(r.consumed)
                ) : (
                  <span aria-label="No consumption entries">—</span>
                )}
              </td>
              <td>
                <strong>{number(r.available)}</strong>
              </td>
              <td className="muted">{units[r.material]}</td>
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
    mode,
    selection,
    cloudDomains,
    cloudDailyWork,
    refreshDailyWork,
  } = useStore();
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [dieselMode, setDieselMode] = useState("litres");
  const [workforceMode, setWorkforceMode] = useState("workforce");
  const s = useMemo(
    () => statistics(db, projectId, from, to),
    [db, projectId, from, to],
  );
  const stock = useMemo(() => inventory(db, projectId), [db, projectId]);
  const customMetrics = useMemo(
    () => customMetricSummaries(db, projectId, from, to),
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
  const domains = [
    ["costs", "Costs"],
    ["workforce", "Workforce"],
    ["materials", "Materials"],
    ["customTracking", "Custom Tracking"],
    ["issues", "Reports / Issues"],
  ] as const;
  const allReady =
    workStatus === "ready" &&
    domains.every(([domain]) => statusFor(domain) === "ready");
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
          {from === today() && to === today()
            ? "Today’s activity"
            : "Selected period"}
          <span className="muted">· {project?.siteName}</span>
        </h2>
        <DateRange
          compact
          summary
          from={from}
          to={to}
          onChange={(a, b) => {
            setFrom(a);
            setTo(b);
          }}
        />
      </div>
      {from > to && (
        <p className="error-message">
          The start date must be before the end date.
        </p>
      )}
      {!presence.hasRecords ? (
        allReady ? (
          <section
            className="panel dashboard-welcome"
            aria-label="Your new site"
          >
            <p>
              Your site is ready. Add your first entry to see activity and
              trends here.
            </p>
            <div className="dashboard-welcome-actions">
              <Link className="btn btn-primary" href="/labour">
                Record labour
              </Link>
              <Link className="btn btn-secondary" href="/materials">
                Add a material entry
              </Link>
            </div>
          </section>
        ) : (
          <>
            {(workStatus === "loading" ||
              domains.some(([domain]) => statusFor(domain) === "loading")) && (
              <div className="panel dashboard-welcome" role="status">
                <p>Loading site activity…</p>
              </div>
            )}
            {domains
              .filter(([domain]) => statusFor(domain) === "error")
              .map(([domain, label]) => (
                <DomainFeedback
                  key={domain}
                  domain={domain}
                  label={label}
                  status="error"
                />
              ))}
            {workStatus === "error" && (
              <div className="info-note" role="alert">
                <p>Daily Work could not be loaded.</p>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={refreshDailyWork}
                >
                  Retry Daily Work
                </Button>
              </div>
            )}
          </>
        )
      ) : (
        <>
          {(presence.diesel || presence.attendance || presence.labour) && (
            <div className="stats-grid dashboard-stats">
              {costsStatus === "ready" && presence.diesel && (
                <>
                  <Stat
                    label="Diesel filled"
                    value={
                      <>
                        {number(s.litres)} <em>L</em>
                      </>
                    }
                    detail="Filled into site machinery"
                    icon={<Fuel size={17} />}
                  />
                  <Stat
                    label="Diesel cost"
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
                      multi ? "Technical present days" : "Technical present"
                    }
                    value={number(s.present)}
                    detail={`${number(s.percentage)}% attendance · ${s.employees} employees`}
                    icon={<UserCheck size={17} />}
                  />
                  <Stat
                    label={multi ? "Technical absent days" : "Technical absent"}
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
                    detail="Technical present + labour"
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
              href="/labour"
              action="Record labour"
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
                  No technical attendance in this period.{" "}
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
                  <h2>Custom site metrics</h2>
                  <span>
                    Sum of recorded values · selected dashboard period
                  </span>
                </div>
                <Link href="/custom-tracking">
                  Open custom tracking <ArrowUpRight size={15} />
                </Link>
              </div>
              {customMetrics.some((metric) => metric.count > 0) && (
                <div className="stats-grid custom-metric-stats">
                  {customMetrics
                    .filter((metric) => metric.count > 0)
                    .map(({ definition, count, total }) => (
                      <Stat
                        key={definition.id}
                        label={definition.name}
                        value={
                          <>
                            {number(total)}{" "}
                            {definition.unit && <em>{definition.unit}</em>}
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
                    .map((metric) => metric.definition.name)
                    .join(", ")}
                  .
                </p>
              )}
            </>
          ) : (
            <DashboardEmptySection
              title="Custom site metrics"
              message="No numeric metrics are selected for this dashboard."
              href="/custom-tracking"
              action="Manage tracking metrics"
            />
          )}
          <div className="section-heading">
            <h2>Materials at a glance</h2>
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
              href="/materials"
              action="Add a material entry"
            />
          ) : (
            <div className="stats-grid four stock-stats">
              {stock
                .filter((row) => presence.materials.has(row.material))
                .map((r) => (
                  <Stat
                    key={r.material}
                    label={r.material}
                    value={
                      <>
                        {number(r.available)} <em>{units[r.material]}</em>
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
                    <h2>Diesel trend</h2>
                    <p>
                      {dieselMode === "cost"
                        ? "Refuelling cost in rupees"
                        : "Diesel filled in litres"}
                    </p>
                  </div>
                  <select
                    aria-label="Diesel chart metric"
                    value={dieselMode}
                    onChange={(e) => setDieselMode(e.target.value)}
                  >
                    <option value="litres">Filled (L)</option>
                    <option value="cost">Cost (₹)</option>
                  </select>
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
                          stroke="#eeeeee"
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
                          stroke="#111"
                          strokeWidth={2}
                          fill="#eeeeee"
                          dot={{ r: 3, fill: "#111" }}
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
                    <h2>Workforce trend</h2>
                    <p>Daily attendance on site</p>
                  </div>
                  <select
                    aria-label="Workforce chart metric"
                    value={workforceMode}
                    onChange={(e) => setWorkforceMode(e.target.value)}
                  >
                    <option value="workforce">Workforce</option>
                    <option value="technical">Technical</option>
                  </select>
                </div>
                {!(workforceMode === "technical"
                  ? presence.attendance
                  : presence.attendance || presence.labour) ? (
                  <p className="dashboard-chart-empty">
                    {workforceMode === "technical"
                      ? "No technical attendance in this period."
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
                            stroke="#eee"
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
                            name="Technical present"
                            fill="#222"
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
                                ? "Technical absent"
                                : "Labourers"
                            }
                            fill="#c7c7c7"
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
                          Technical present
                        </span>
                      )}
                      {(workforceMode === "technical"
                        ? presence.attendance
                        : presence.labour) && (
                        <span>
                          <i />
                          {workforceMode === "technical"
                            ? "Technical absent"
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
          {materialsStatus === "ready" && presence.materials.size > 0 && (
            <>
              <div className="section-heading">
                <h2>Material inventory</h2>
                <Link href="/materials">
                  Open material log <ArrowUpRight size={15} />
                </Link>
              </div>
              <Inventory projectId={projectId} recordedOnly />
              <p className="hint">
                — means no entries of that type. Stock uses all recorded dates.
              </p>
            </>
          )}
          <OperationsOverview projectId={projectId} from={from} to={to} />
          <div className="quick-actions">
            <span>Quick entry</span>
            <Link href="/diesel">
              Diesel log <ArrowUpRight size={15} />
            </Link>
            <Link href="/attendance">
              Mark attendance <ArrowUpRight size={15} />
            </Link>
            <Link href="/labour">
              Labour headcount <ArrowUpRight size={15} />
            </Link>
            <Link href="/materials">
              Material log <ArrowUpRight size={15} />
            </Link>
          </div>
        </>
      )}
    </>
  );
}
