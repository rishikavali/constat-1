"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { number } from "@/lib/format";
import { withReportingPeriod, type ReportingPeriod } from "@/lib/reporting-period";
import { workforceAttendanceRows, workforceLabourDays } from "@/lib/workforce-overview";
import { projectVersionedEntries } from "@/lib/versioned-tracking";
import type { GroupMetric } from "@/lib/tracking-group-statistics";
import type { TechnicalEmployee } from "@/lib/models";
import { useStore } from "./store";
import { CloudDomainGate } from "./cloud-domain";
import { useReportingPeriod } from "./reporting-period";
import { Button } from "./ui";

type Person = Pick<TechnicalEmployee, "id" | "name" | "employeeType" | "status">;
type RosterState = { key: string; people: Person[]; error: string };

function SummaryHeading({ id, label, href }: { id: string; label: string; href: string }) {
  return <h2 id={id} className="workforce-overview-heading">
    <Link href={href}><span>{label}</span><ChevronRight size={18} aria-hidden="true" /></Link>
  </h2>;
}

function EmployeeAttendanceSummary({ projectId, item, from, to, period }: {
  projectId: string; item: GroupMetric; from: string; to: string; period: ReportingPeriod;
}) {
  const { db, mode, role, repo, workspace, trackingViewMetricIds } = useStore();
  const needsLimitedRoster = role === "Employee" &&
    !(trackingViewMetricIds?.includes("employees") && trackingViewMetricIds.includes("non-technical-employees"));
  const key = `${workspace?.authUser?.id ?? ""}:${projectId}`;
  const [attempt, setAttempt] = useState(0);
  const [rosterState, setRosterState] = useState<RosterState | null>(null);
  useEffect(() => {
    if (mode !== "supabase" || !needsLimitedRoster) return;
    let current = true;
    void (async () => {
      try {
        const { data, error } = await createClient().rpc("attendance_employee_roster", { target_project_id: projectId });
        if (!current) return;
        setRosterState({ key, error: error?.message ?? "", people: (data ?? []).map(row => ({
          id: row.id, name: row.name, status: row.status === "active" ? "Active" : "Inactive",
          employeeType: row.employee_type === "non_technical" ? "Non-Technical" : "Technical",
        })) });
      } catch (error) {
        if (current) setRosterState({ key, people: [], error: error instanceof Error ? error.message : "The roster could not be read." });
      }
    })();
    return () => { current = false; };
  }, [mode, needsLimitedRoster, projectId, key, attempt]);
  const people = useMemo<Person[]>(() => {
    if (!needsLimitedRoster) return projectVersionedEntries(db).employees.filter(row => row.projectId === projectId);
    if (mode !== "supabase") return repo.attendanceRoster(projectId);
    return rosterState?.key === key ? rosterState.people : [];
  }, [db, mode, needsLimitedRoster, repo, projectId, rosterState, key]);
  const scopedRoster = rosterState?.key === key ? rosterState : null;
  const ready = !needsLimitedRoster || mode !== "supabase" || scopedRoster !== null;
  const summary = useMemo(() => ready && !scopedRoster?.error
    ? workforceAttendanceRows(db, projectId, from, to, people)
    : null, [db, projectId, from, to, people, ready, scopedRoster?.error]);
  const rows = [
    ...(summary?.technical ?? []).map(person => ({ ...person, category: "Technical" })),
    ...(summary?.nonTechnical ?? []).map(person => ({ ...person, category: "Non-technical" })),
    ...(summary?.unknown ?? []).map(person => ({ ...person, category: "Unavailable" })),
  ].filter(person => person.present + person.absent > 0);
  return <CloudDomainGate domains={["workforce", "customTracking"]}>
    <section className="workforce-overview-card" aria-labelledby="workforce-overview-attendance">
      <SummaryHeading id="workforce-overview-attendance" label="Employee attendance" href={withReportingPeriod(item.href, period)} />
      {!ready ? <p className="workforce-overview-feedback" role="status">Loading employees…</p> : scopedRoster?.error ?
        <div className="workforce-overview-feedback" role="alert">The attendance roster could not be loaded. {scopedRoster.error}
          <Button type="button" variant="secondary" onClick={() => { setRosterState(null); setAttempt(value => value + 1); }}>Retry</Button></div> :
        <div className="workforce-overview-table-wrap"><table className="workforce-overview-table">
          <colgroup><col /><col /><col /><col /></colgroup>
          <thead><tr><th scope="col">Employee</th><th scope="col">Category</th><th scope="col">Present (days)</th><th scope="col">Absent (days)</th></tr></thead>
          <tbody>{rows.length ? rows.map(person => <tr key={person.id}>
            <th scope="row"><Link href={withReportingPeriod(item.href, period, person.id)}>{person.name}</Link></th>
            <td className="workforce-overview-category">{person.category}</td>
            <td>{number(person.present, 0)}</td><td>{number(person.absent, 0)}</td>
          </tr>) : <tr><td className="workforce-overview-empty" colSpan={4}>No attendance recorded in this period.</td></tr>}</tbody>
        </table></div>}
    </section>
  </CloudDomainGate>;
}

function LabourSummary({ projectId, item, from, to, period }: {
  projectId: string; item: GroupMetric; from: string; to: string; period: ReportingPeriod;
}) {
  const { db } = useStore();
  const summary = useMemo(() => workforceLabourDays(db, projectId, from, to), [db, projectId, from, to]);
  return <CloudDomainGate domains={["workforce", "customTracking"]}>
    <section className="workforce-overview-card" aria-labelledby="workforce-overview-labour">
      <SummaryHeading id="workforce-overview-labour" label="Labour" href={withReportingPeriod(item.href, period)} />
      <div className="workforce-overview-labour-scroll"><dl className="workforce-overview-labour-stats">
        <div><dt>Total labour</dt><dd><strong>{number(summary.total, 0)}</strong><span>person-days</span></dd></div>
        <div><dt>Recorded days</dt><dd><strong>{number(summary.recordedDays, 0)}</strong><span>days</span></dd></div>
        <div><dt>Avg. labour per recorded day</dt><dd>{summary.average === null ? <strong>—</strong> : <><strong>{number(Math.round(summary.average * 10) / 10, 1)}</strong><span>people</span></>}</dd></div>
      </dl></div>
      {!summary.recordedDays && <p className="workforce-overview-empty-note">No labour records in this period.</p>}
    </section>
  </CloudDomainGate>;
}

export function WorkforceGroupOverview({ projectId, items }: { projectId: string; items: GroupMetric[] }) {
  const { from, to, period, setPeriod, outsideBoundary } = useReportingPeriod();
  useEffect(() => { if (period.preset === "Today") setPeriod({ preset: "All time" }); }, [period.preset, setPeriod]);
  const attendance = items.find(item => item.id === "attendance");
  const labour = items.find(item => item.id === "labour");
  return <div className="workforce-overview">
    {!attendance && !labour && <p className="hint">No activity summaries available for this group.</p>}
    {attendance && <EmployeeAttendanceSummary projectId={projectId} item={attendance} from={outsideBoundary ? "9999-12-31" : from} to={to} period={period} />}
    {labour && <LabourSummary projectId={projectId} item={labour} from={outsideBoundary ? "9999-12-31" : from} to={to} period={period} />}
  </div>;
}
