"use client";
import { useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { operationsStatistics } from "@/lib/operations-statistics";
import { number, money } from "@/lib/format";
import { useStore } from "./store";
import { Stat, Badge, Button } from "./ui";
import { OperationChart } from "./operation-charts";
export function OperationsOverview({
  projectId,
  from,
  to,
}: {
  projectId: string;
  from: string;
  to: string;
}) {
  const {
    db,
    mode,
    selection,
    cloudDailyWork,
    refreshDailyWork,
    cloudDomains,
    refreshCloudDomain,
  } = useStore();
  const s = operationsStatistics(db, projectId, from, to);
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
  return (
    <section className="operations-overview">
      <div className="section-heading">
        <h2>Site operations</h2>
        <span className="muted">Selected period unless noted</span>
      </div>
      <div className="stats-grid dashboard-stats">
        <Stat
          label="Equipment usage"
          value={materialsState === "ready" ? s.used : "—"}
          detail={
            materialsState === "ready"
              ? from === to
                ? "Items marked used"
                : "Equipment-days marked used"
              : summaryDetail(materialsState)
          }
        />
        <Stat
          label="Work activities"
          value={workState === "ready" ? s.activities : "—"}
          detail={
            workState === "loading"
              ? "Loading Daily Work…"
              : workState === "error"
                ? "Daily Work unavailable"
                : `${s.completed} completed · ${s.ongoing} ongoing`
          }
        />
        <Stat
          label="Site expenses"
          value={costsState === "ready" ? money(s.expenses) : "—"}
          detail={
            costsState === "ready"
              ? `${money(s.net)} net cash movement`
              : summaryDetail(costsState)
          }
        />
        <Stat
          label="Open site issues"
          value={issuesState === "ready" ? s.open : "—"}
          detail={
            issuesState === "ready"
              ? `Current · ${s.high} high / ${s.critical} critical unresolved`
              : summaryDetail(issuesState)
          }
        />
        <Stat
          label="Steel consumed"
          value={materialsState === "ready" ? `${number(s.steel)} tonnes` : "—"}
          detail={
            materialsState === "ready"
              ? "Included in steel inventory"
              : summaryDetail(materialsState)
          }
        />
        <Stat
          label="Concrete consumed"
          value={materialsState === "ready" ? `${number(s.concrete)} m³` : "—"}
          detail={
            materialsState === "ready"
              ? `${number(s.monthlyConcrete)} m³ this month`
              : summaryDetail(materialsState)
          }
        />
      </div>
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
            <p>{label} could not be loaded. Other summaries remain available.</p>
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
          {materialsState === "ready" && <div className="charts-grid">
            <OperationChart
              title="Steel by consumption area"
              data={s.areas}
              dataKey="steel"
              nameKey="area"
              dateAxis={false}
              unit="tonnes"
            />
            <OperationChart
              title="Concrete by consumption area"
              data={s.areas}
              dataKey="concrete"
              nameKey="area"
              dateAxis={false}
              unit="m³"
            />
          </div>}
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
                    <Link href="/work">{r.description}</Link>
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
              ) : (<>
                <p>
                  {s.raised} raised · {s.resolved} resolved in selected period
                </p>
                {s.recentIssues.length ? s.recentIssues.map((r) => (
                <p key={r.id}>
                  <Link href="/issues">{r.title}</Link>
                  <Badge>{r.status}</Badge>
                </p>
                )) : <p>No issues in this period.</p>}
              </>)}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
