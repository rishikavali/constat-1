"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { displayDate, number } from "@/lib/format";
import { workforceAttendanceRows, workforceLabourDays } from "@/lib/workforce-overview";
import { projectVersionedEntries } from "@/lib/versioned-tracking";
import type { GroupMetric } from "@/lib/tracking-group-statistics";
import type { TechnicalEmployee } from "@/lib/models";
import { useStore } from "./store";
import { CloudDomainGate } from "./cloud-domain";
import { openReportingPeriodSelector, useReportingPeriod } from "./reporting-period";
import { Table, Button } from "./ui";

type Person = Pick<TechnicalEmployee, "id" | "name" | "employeeType" | "status">;
type RosterState = { key: string; people: Person[]; error: string };

function EmployeeAttendanceSummary({ projectId, item, from, to }: {
  projectId: string; item: GroupMetric; from: string; to: string;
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
  const groups = [
    { label: "Technical employees", rows: summary?.technical ?? [] },
    { label: "Non-technical employees", rows: summary?.nonTechnical ?? [] },
  ];
  return <CloudDomainGate domains={["workforce", "customTracking"]}>
    <section className="workforce-overview-section" aria-labelledby="workforce-overview-attendance">
      <div className="workforce-overview-heading"><h2 id="workforce-overview-attendance">Employee attendance</h2>
        <Link href={item.href}>View attendance <span aria-hidden="true">→</span></Link></div>
      {!ready ? <p className="hint" role="status">Loading employees…</p> : scopedRoster?.error ?
        <div className="info-note" role="alert">The attendance roster could not be loaded. {scopedRoster.error}
          <Button type="button" variant="secondary" onClick={() => { setRosterState(null); setAttempt(value => value + 1); }}>Retry</Button></div> :
        <div className="workforce-overview-table-wrap"><table className="workforce-overview-table">
          <thead><tr><th scope="col">Employee</th><th scope="col">Present (days)</th><th scope="col">Absent (days)</th></tr></thead>
          <tbody>{groups.map(group => <Fragment key={group.label}>
            <tr className="workforce-overview-group-row" key={`${group.label}:heading`}><th scope="rowgroup" colSpan={3}>{group.label}</th></tr>
            {group.rows.length ? group.rows.map(person => <tr key={person.id}><th scope="row">{person.name}</th>
              <td>{number(person.present, 0)}</td><td>{number(person.absent, 0)}</td></tr>) :
              <tr className="workforce-overview-empty-group" key={`${group.label}:empty`}><td colSpan={3}>No employees in this group.</td></tr>}
          </Fragment>)}
          {summary?.unknown.length ? <>
            <tr className="workforce-overview-group-row"><th scope="rowgroup" colSpan={3}>Classification unavailable for saved marks</th></tr>
            {summary.unknown.map(person => <tr key={person.id}><th scope="row">{person.name}</th>
              <td>{number(person.present, 0)}</td><td>{number(person.absent, 0)}</td></tr>)}
          </> : null}</tbody>
        </table></div>}
    </section>
  </CloudDomainGate>;
}

function LabourSummary({ projectId, item, from, to, multiDay }: {
  projectId: string; item: GroupMetric; from: string; to: string; multiDay: boolean;
}) {
  const { db } = useStore();
  const summary = useMemo(() => workforceLabourDays(db, projectId, from, to), [db, projectId, from, to]);
  return <CloudDomainGate domains={["workforce", "customTracking"]}>
    <section className="workforce-overview-section" aria-labelledby="workforce-overview-labour">
      <div className="workforce-overview-heading"><h2 id="workforce-overview-labour">Labour</h2>
        <Link href={item.href}>View labour records <span aria-hidden="true">→</span></Link></div>
      {summary.rows.length ? <>
        <Table className="workforce-overview-labour" rows={summary.rows} pageSize={15} showAdditionalFields={false}
          recordList={{ totalCount: summary.rows.length, periodCount: summary.rows.length,
            onClear: () => {}, onChangePeriod: openReportingPeriodSelector }}
          columns={[{ title: "Date", render: row => displayDate(row.date) },
            { title: "Labour count", className: "numeric-column", render: row => number(row.count, 0) }]} />
        <div className="workforce-overview-labour-total"><strong>Total for selected period</strong>
          <strong>{number(summary.total, 0)} {multiDay ? "person-days" : summary.total === 1 ? "worker" : "workers"}</strong></div>
      </> : <div className="workforce-overview-empty">No labour records in this period.</div>}
    </section>
  </CloudDomainGate>;
}

export function WorkforceGroupOverview({ projectId, items }: { projectId: string; items: GroupMetric[] }) {
  const { from, to, period, outsideBoundary } = useReportingPeriod();
  const attendance = items.find(item => item.id === "attendance");
  const labour = items.find(item => item.id === "labour");
  const multiDay = period.preset === "All time" || from !== to;
  return <div className="workforce-overview">
    {!attendance && !labour && <p className="hint">No activity summaries available for this group.</p>}
    {attendance && <EmployeeAttendanceSummary projectId={projectId} item={attendance} from={outsideBoundary ? "9999-12-31" : from} to={to} />}
    {labour && <LabourSummary projectId={projectId} item={labour} from={outsideBoundary ? "9999-12-31" : from} to={to} multiDay={multiDay} />}
  </div>;
}
