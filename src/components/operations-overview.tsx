"use client";
import { useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { operationsStatistics } from "@/lib/operations-statistics";
import { number, money } from "@/lib/format";
import { dashboardPresence } from "@/lib/dashboard-presence";
import { DashboardEmptySection } from "./dashboard-empty-section";
import { useStore } from "./store";
import { Stat, Badge, Button } from "./ui";
import { OperationChart } from "./operation-charts";
import type { DashboardTotalOption } from "@/lib/dashboard-totals";
import { visibleTrackingGroups } from "@/lib/tracking-group-navigation";
export function OperationsOverview({
  projectId,
  from,
  to,
  visibleTotalIds,
  options,
}: {
  projectId: string;
  from: string;
  to: string;
  visibleTotalIds: Set<string>;
  options: DashboardTotalOption[];
}) {
  const {
    db,
    role,
    readOnly,
    mode,
    selection,
    cloudDailyWork,
    refreshDailyWork,
    cloudDomains,
    refreshCloudDomain,
    trackingViewMetricIds,
    trackingMetricIds,
  } = useStore();
  const viewMetricIds = trackingViewMetricIds ?? trackingMetricIds ?? null;
  const canOpenMetric = (id: string) => role === "Super Admin" || viewMetricIds?.includes(id) === true;
  const canOpenWorkGroup = (role === "Super Admin" || viewMetricIds !== null) &&
    visibleTrackingGroups(db, projectId, viewMetricIds, false).some(group => group.id === "Daily Work");
  const s = operationsStatistics(db, projectId, from, to);
  const presence = dashboardPresence(db, projectId, from, to);
  const [expanded, setExpanded] = useState(false);
  const cloudWorkIsScoped =
    cloudDailyWork.organizationId === selection.companyId &&
    cloudDailyWork.projectId === projectId;
  const workState =
    mode !== "supabase"
      ? "ready"
      : !cloudWorkIsScoped || cloudDailyWork.loading
        ? "loading"
        : cloudDailyWork.error
          ? "error"
          : "ready";
  const domainState = (domain: "materials" | "costs" | "issues") => {
    if (mode !== "supabase") return "ready" as const;
    const state = cloudDomains[domain];
    if (
      state.organizationId !== selection.companyId ||
      state.projectId !== projectId ||
      state.loading
    )
      return "loading" as const;
    return state.error ? ("error" as const) : ("ready" as const);
  };
  const materialsState = domainState("materials");
  const costsState = domainState("costs");
  const issuesState = domainState("issues");
  const summaryDetail = (state: "ready" | "loading" | "error") =>
    state === "loading" ? "Loading…" : "Records unavailable";
  const show = (id: string) => visibleTotalIds.has(`operations:${id}`);
  const totalLabel = (id: string) => options.find((option) => option.id === `operations:${id}`)?.label ?? "";
  const hasVisibleCard =
    (show("equipment") && (materialsState !== "ready" || presence.equipment)) ||
    (show("expenses") && (costsState !== "ready" || presence.accounts)) ||
    (show("issues") && (issuesState !== "ready" || presence.issues)) ||
    (show("steel") && (materialsState !== "ready" || presence.steel));
  const hasOperations =
    presence.equipment ||
    presence.work ||
    presence.accounts ||
    presence.issues ||
    presence.steel ||
    presence.concrete;
  if (
    [workState, materialsState, costsState, issuesState].every(
      (state) => state === "ready",
    ) &&
    !hasOperations
  ) {
    return (
      <section className="operations-overview">
        <DashboardEmptySection
          title="Site operations"
          message="No work, equipment use, expenses or consumption entries in this period, and no site issues yet."
          href={readOnly || !canOpenWorkGroup ? undefined : "/work-activities"}
          action={readOnly || !canOpenWorkGroup ? undefined : "View daily work"}
        />
      </section>
    );
  }
  return (
    <section className="operations-overview">
      <div className="section-heading">
        <h2>Site operations</h2>
        {hasVisibleCard && <span className="muted">Selected period unless noted</span>}
      </div>
      {hasVisibleCard && <div className="stats-grid dashboard-stats">
        {show("equipment") && (materialsState !== "ready" || presence.equipment) && (
          <Stat
            label={totalLabel("equipment")}
            value={materialsState === "ready" ? s.used : "—"}
            detail={
              materialsState === "ready"
                ? from === to
                  ? "Items marked used"
                  : "Equipment-days marked used"
                : summaryDetail(materialsState)
            }
          />
        )}
        {show("expenses") && (costsState !== "ready" || presence.accounts) && (
          <Stat
            label={totalLabel("expenses")}
            value={
              costsState === "ready" && presence.expenses
                ? money(s.expenses)
                : "—"
            }
            detail={
              costsState === "ready"
                ? `${presence.expenses ? "" : "No expense entries · "}${money(s.net)} net cash movement`
                : summaryDetail(costsState)
            }
          />
        )}
        {show("issues") && (issuesState !== "ready" || presence.issues) && (
          <Stat
            label={totalLabel("issues")}
            value={issuesState === "ready" ? s.open : "—"}
            detail={
              issuesState === "ready"
                ? `Current · ${s.high} high / ${s.critical} critical unresolved`
                : summaryDetail(issuesState)
            }
          />
        )}
        {show("steel") && (materialsState !== "ready" || presence.steel) && (
          <Stat
            label={totalLabel("steel")}
            value={
              materialsState === "ready" ? `${number(s.steel)} tonnes` : "—"
            }
            detail={
              materialsState === "ready"
                ? "Included in steel inventory"
                : summaryDetail(materialsState)
            }
          />
        )}
      </div>}
      {workState === "error" && (
        <div className="info-note" role="alert">
          <p>
            Daily Work could not be loaded. Other dashboard summaries remain
            available.
          </p>
          <Button type="button" variant="secondary" onClick={refreshDailyWork}>
            Retry Daily Work
          </Button>
        </div>
      )}
      {(["materials", "costs", "issues"] as const).map((domain) => {
        const state = domainState(domain);
        if (state !== "error") return null;
        const label =
          domain === "materials"
            ? "Materials"
            : domain === "costs"
              ? "Costs"
              : "Reports / Issues";
        return (
          <div className="info-note" role="alert" key={domain}>
            <p>
              {label} could not be loaded. Other summaries remain available.
            </p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => refreshCloudDomain(domain)}
            >
              Retry {label}
            </Button>
          </div>
        );
      })}
      <button
        className="overview-expand"
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
      >
        Consumption breakdown & recent activity <ChevronDown size={16} />
      </button>
      {expanded && (
        <>
          {materialsState === "ready" && (
            <div className="charts-grid">
              {presence.steelAreas.size &&
              s.areas.some((area) => presence.steelAreas.has(area.area)) ? (
                <OperationChart
                  title="Steel by consumption area"
                  data={s.areas.filter((area) =>
                    presence.steelAreas.has(area.area),
                  )}
                  dataKey="steel"
                  nameKey="area"
                  dateAxis={false}
                  unit="tonnes"
                />
              ) : (
                <DashboardEmptySection
                  title="Steel consumption"
                  message="No steel entries with a consumption area in this period."
                />
              )}
              {presence.concrete ? (
                <OperationChart
                  title="Concrete by consumption area"
                  data={s.areas.filter((area) =>
                    presence.concreteAreas.has(area.area),
                  )}
                  dataKey="concrete"
                  nameKey="area"
                  dateAxis={false}
                  unit="m³"
                />
              ) : (
                <DashboardEmptySection
                  title="Concrete consumption"
                  message="No concrete entries in this period."
                />
              )}
            </div>
          )}
          {materialsState === "ready" && s.unclassifiedSteel > 0 && (
            <p className="hint">
              Unclassified legacy steel consumption:{" "}
              {number(s.unclassifiedSteel)} tonnes. Complete its area in
              Material Log.
            </p>
          )}
          <div className="charts-grid">
            <div className="panel breakdown-list">
              <h2>Recent work</h2>
              {workState === "loading" ? (
                <p role="status">Loading Daily Work…</p>
              ) : workState === "error" ? (
                <p>Daily Work unavailable. Retry the work summary above.</p>
              ) : s.recentWork.length ? (
                s.recentWork.map((r) => (
                  <p key={r.id}>
                    {canOpenMetric("work") ? <Link href="/work">{r.description}</Link> : r.description}
                    <Badge>{r.status}</Badge>
                  </p>
                ))
              ) : (
                <p>No work in this period.</p>
              )}
              {workState === "ready" &&
                s.workQuantities.map((r) => (
                  <p key={r.label}>
                    <span>{r.label}</span>
                    <strong>{number(r.quantity)}</strong>
                  </p>
                ))}
            </div>
            <div className="panel breakdown-list">
              <h2>Recent issues</h2>
              {issuesState === "loading" ? (
                <p role="status">Loading issues…</p>
              ) : issuesState === "error" ? (
                <p>Issues unavailable. Retry the summary above.</p>
              ) : (
                <>
                  {(s.recentIssues.length > 0 || s.resolved > 0) && (
                    <p>
                      {s.raised} raised · {s.resolved} resolved in selected
                      period
                    </p>
                  )}
                  {s.recentIssues.length ? (
                    s.recentIssues.map((r) => (
                      <p key={r.id}>
                        {canOpenMetric("issues") ? <Link href="/issues">{r.title}</Link> : r.title}
                        <Badge>{r.status}</Badge>
                      </p>
                    ))
                  ) : (
                    <p>No issues in this period.</p>
                  )}
                </>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
