"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { number } from "@/lib/format";
import { withReportingPeriod, type ReportingPeriod } from "@/lib/reporting-period";
import { workforceAttendanceRows, workforceLabourDays } from "@/lib/workforce-overview";
import { projectVersionedEntries } from "@/lib/versioned-tracking";
import { employeeRegisterRows, employeeRegisters, visibleEmployeeRegisters, type EmployeeRegister } from "@/lib/employee-register";
import type { GroupMetric } from "@/lib/tracking-group-statistics";
import type { TechnicalEmployee } from "@/lib/models";
import { useStore } from "./store";
import { CloudDomainGate } from "./cloud-domain";
import { ReportingPeriodGate, useReportingPeriod } from "./reporting-period";
import { Button } from "./ui";
import { SummaryFigures, SummaryMeasure, SummaryRecordLink, SummarySection } from "./summary-register-link";

type Person = Pick<TechnicalEmployee, "id" | "name" | "designation" | "employeeType" | "status">;
type RosterState = { key: string; people: Person[]; error: string };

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
          id: row.id, name: row.name, designation: row.designation, status: row.status === "active" ? "Active" : "Inactive",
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
  const totals = rows.reduce((total, person) => ({
    present: total.present + person.present,
    absent: total.absent + person.absent,
  }), { present: 0, absent: 0 });
  return <CloudDomainGate domains={["workforce", "customTracking"]}>
    <SummarySection className="workforce-overview-card" id="workforce-overview-attendance"
      label="Employee attendance" href={withReportingPeriod(item.href, period)}>
      {!ready ? <p className="workforce-overview-feedback" role="status">Loading employees…</p> : scopedRoster?.error ?
        <div className="workforce-overview-feedback" role="alert">The attendance roster could not be loaded. {scopedRoster.error}
          <Button type="button" variant="secondary" onClick={() => { setRosterState(null); setAttempt(value => value + 1); }}>Retry</Button></div> :
        <div className="workforce-overview-table-wrap work-value-table" role="region" aria-label="Attendance totals by employee" tabIndex={0}>
          <table className="workspace-table workforce-overview-table">
          <colgroup><col /><col /><col /><col /><col /><col /></colgroup>
          <thead><tr><th scope="col">Sl. No.</th><th scope="col">Employee</th><th scope="col">Designation</th><th scope="col">Category</th>
            <th scope="col" className="workforce-overview-days">Present (days)</th>
            <th scope="col" className="workforce-overview-days">Absent (days)</th></tr></thead>
          <tbody>{rows.length ? rows.map((person, index) => <tr key={person.id}>
            <td className="work-serial" data-table-column="serial">{number(index + 1, 0)}</td>
            <th scope="row" className="work-name"><SummaryRecordLink href={withReportingPeriod(item.href, period, person.id)}>{person.name}</SummaryRecordLink></th>
            <td>{person.designation?.trim() || "—"}</td>
            <td className="workforce-overview-category">{person.category}</td>
            <td className="workforce-overview-days">{number(person.present, 0)}</td>
            <td className="workforce-overview-days">{number(person.absent, 0)}</td>
          </tr>) : <tr><td className="workforce-overview-empty" colSpan={6}>No attendance recorded in this period.</td></tr>}</tbody>
          <tfoot><tr><th scope="row" colSpan={4}>Total employee-days</th>
            <td className="workforce-overview-days">{number(totals.present, 0)}</td>
            <td className="workforce-overview-days">{number(totals.absent, 0)}</td></tr></tfoot>
        </table></div>}
    </SummarySection>
  </CloudDomainGate>;
}

function LabourSummary({ projectId, item, from, to, period }: {
  projectId: string; item: GroupMetric; from: string; to: string; period: ReportingPeriod;
}) {
  const { db } = useStore();
  const summary = useMemo(() => workforceLabourDays(db, projectId, from, to), [db, projectId, from, to]);
  return <CloudDomainGate domains={["workforce", "customTracking"]}>
    <SummarySection className="workforce-overview-card" id="workforce-overview-labour"
      label="Labour" href={withReportingPeriod(item.href, period)}>
      <SummaryFigures className="workforce-overview-labour-stats" figures={[
        { label: "Total labour", value: <SummaryMeasure value={number(summary.total, 0)} unit={summary.total === 1 ? "person-day" : "person-days"} /> },
        { label: "Recorded days", value: <SummaryMeasure value={number(summary.recordedDays, 0)} unit={summary.recordedDays === 1 ? "day" : "days"} /> },
        { label: "Avg. per recorded day", value: summary.average === null ? <SummaryMeasure value="—" />
          : <SummaryMeasure value={number(Math.round(summary.average * 10) / 10, 1)} unit="people" /> },
      ]} />
      {!summary.recordedDays && <p className="workforce-overview-empty-note">No labour records in this period.</p>}
    </SummarySection>
  </CloudDomainGate>;
}

function CurrentActiveEmployees({ projectId, visible }: { projectId: string; visible: EmployeeRegister[] }) {
  const { db } = useStore();
  const activeIds = new Set<string>();
  const figures = employeeRegisters.map(register => {
    if (!visible.includes(register)) return { label: register.heading, value: <SummaryMeasure value="—" /> };
    const rows = employeeRegisterRows(db, projectId, register).filter(row => row.values.status === "Active");
    for (const row of rows) activeIds.add(row.id);
    return {
      label: register.heading,
      value: <Link className="workforce-active-count" href={`/employees?category=${register.category}&status=active`}
        aria-label={`View active ${register.heading.toLowerCase()}`}><SummaryMeasure value={number(rows.length, 0)} /></Link>,
    };
  });
  return <SummarySection className="workforce-overview-card" id="workforce-overview-current-employees"
    label="Current active employees" href="/employees">
    <SummaryFigures className="workforce-active-figures"
      figures={[...figures, { label: "Total active employees", value: <SummaryMeasure value={number(activeIds.size, 0)} /> }]} />
    <p className="workforce-overview-empty-note">Current roster · independent of selected period</p>
  </SummarySection>;
}

export function WorkforceGroupOverview({ projectId, items }: { projectId: string; items: GroupMetric[] }) {
  const { db, trackingViewMetricIds, trackingMetricIds } = useStore();
  const { from, to, period, setPeriod, outsideBoundary } = useReportingPeriod();
  useEffect(() => { if (period.preset === "Today") setPeriod({ preset: "All time" }); }, [period.preset, setPeriod]);
  const attendance = items.find(item => item.id === "attendance");
  const labour = items.find(item => item.id === "labour");
  const visible = visibleEmployeeRegisters(db, projectId, trackingViewMetricIds ?? trackingMetricIds);
  return <div className="workforce-overview">
    {!attendance && !labour && !visible.length && <p className="hint">No activity summaries available for this group.</p>}
    {(attendance || labour) && <ReportingPeriodGate>
      {attendance && <EmployeeAttendanceSummary projectId={projectId} item={attendance} from={outsideBoundary ? "9999-12-31" : from} to={to} period={period} />}
      {labour && <LabourSummary projectId={projectId} item={labour} from={outsideBoundary ? "9999-12-31" : from} to={to} period={period} />}
    </ReportingPeriodGate>}
    {visible.length > 0 && <CloudDomainGate domains={["workforce", "customTracking"]}>
      <CurrentActiveEmployees projectId={projectId} visible={visible} />
    </CloudDomainGate>}
  </div>;
}
