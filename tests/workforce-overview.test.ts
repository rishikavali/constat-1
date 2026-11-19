import { describe, expect, it } from "vitest";
import { createSeed } from "../src/lib/seed";
import { workforceAttendanceRows, workforceLabourDays } from "../src/lib/workforce-overview";
import { linkedReportingPeriod, withReportingPeriod } from "../src/lib/reporting-period";

describe("Workforce overview", () => {
  it("groups current and historical people by saved classification and counts updated marks once per date", () => {
    const db = createSeed("data:image/png;base64,test");
    const site = db.projects[0].id;
    const [technical, nonTechnical, unmarked] = db.employees.slice(0, 3);
    technical.employeeType = "Technical";
    nonTechnical.employeeType = "Non-Technical";
    nonTechnical.status = "Inactive";
    unmarked.employeeType = "Technical";
    db.employees = [technical, nonTechnical, unmarked];
    db.attendance = [
      { ...db.attendance[0], id: "old", projectId: site, employeeId: technical.id, date: "2026-11-17", status: "Absent", updatedAt: "2026-11-17T08:00:00Z" },
      { ...db.attendance[0], id: "updated", projectId: site, employeeId: technical.id, date: "2026-11-17", status: "Present", updatedAt: "2026-11-17T09:00:00Z" },
      { ...db.attendance[0], id: "next-day", projectId: site, employeeId: technical.id, date: "2026-11-18", status: "Present" },
      { ...db.attendance[0], id: "inactive-mark", projectId: site, employeeId: nonTechnical.id, date: "2026-11-17", status: "Absent" },
    ];
    const result = workforceAttendanceRows(db, site, "2026-11-17", "2026-11-18", db.employees);
    expect(result.technical.find(row => row.id === technical.id)).toMatchObject({ present: 2, absent: 0 });
    expect(result.technical.find(row => row.id === unmarked.id)).toMatchObject({ present: 0, absent: 0 });
    expect(result.nonTechnical).toMatchObject([{ id: nonTechnical.id, present: 0, absent: 1 }]);
    expect(workforceAttendanceRows(db, site, "2026-11-18", "2026-11-18", db.employees).nonTechnical).toEqual([]);
  });

  it("combines saved labour records by date, keeps zero distinct, and totals the full selected period", () => {
    const db = createSeed("data:image/png;base64,test");
    const site = db.projects[0].id;
    db.labour = [
      { ...db.labour[0], id: "labour-a", projectId: site, date: "2026-11-17", count: 4 },
      { ...db.labour[0], id: "labour-b", projectId: site, date: "2026-11-17", count: 3 },
      { ...db.labour[0], id: "labour-zero", projectId: site, date: "2026-11-18", count: 0 },
      { ...db.labour[0], id: "other-site", projectId: "other-site", date: "2026-11-18", count: 100 },
    ];
    expect(workforceLabourDays(db, site, "2026-11-17", "2026-11-18")).toMatchObject({
      rows: [{ date: "2026-11-18", count: 0 }, { date: "2026-11-17", count: 7 }], total: 7, recordedDays: 2, average: 3.5,
    });
    expect(workforceLabourDays(db, site, "2026-11-18", "2026-11-18")).toMatchObject({
      rows: [{ date: "2026-11-18", count: 0 }], total: 0, recordedDays: 1, average: 0,
    });
    expect(workforceLabourDays(db, site, "2026-11-16", "2026-11-16")).toMatchObject({ rows: [], total: 0, recordedDays: 0, average: null });
  });

  it("averages only recorded labour dates and carries a custom period with a stable employee ID", () => {
    const db = createSeed("data:image/png;base64,test");
    const site = db.projects[0].id;
    db.labour = [9, 8, 8, 8, 0].map((count, index) => ({ ...db.labour[0], id: `day-${index}`,
      projectId: site, date: `2026-11-${String(index + 1).padStart(2, "0")}`, count }));
    expect(workforceLabourDays(db, site, "2026-11-01", "2026-11-05")).toMatchObject({ total: 33, recordedDays: 5, average: 6.6 });
    const href = withReportingPeriod("/attendance", { preset: "Custom", from: "2026-11-01", to: "2026-11-05" }, "employee-id");
    expect(href).toBe("/attendance?period=Custom&from=2026-11-01&to=2026-11-05&employeeId=employee-id");
    expect(linkedReportingPeriod(new URLSearchParams(href.split("?")[1]))).toEqual({ preset: "Custom", from: "2026-11-01", to: "2026-11-05" });
  });
});
