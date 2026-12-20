import { describe, expect, it } from "vitest";
import { defaultMetricConfiguration, type DefaultMetricId } from "@/lib/default-tracking";
import { DEMO_PROJECT_ID } from "@/lib/demo-sample";
import { shiftDay, today } from "@/lib/format";
import { csvReport } from "@/lib/operational-report";
import { machineryUsageTotals } from "@/lib/machinery-usage";
import { createSeed, createDemoSeed } from "@/lib/seed";
import { prepareSiteReport, siteReportOptions, type ReportRequest } from "@/lib/site-reports";
import { registerActivityOptions, registerActivityRows } from "@/lib/register-activity";
import { dashboardReportHref, dailyRecordHref } from "@/lib/daily-report-navigation";
import { clearSiteRecordContext } from "@/lib/register-links";
import { workItemPricedTotalsForRange, workItemRatesForSite } from "@/lib/work-sheet";

const site = DEMO_PROJECT_ID;
const request = (id: string, overrides: Partial<ReportRequest> = {}): ReportRequest => ({
  id, from: "", to: "", period: "All time", filterId: "", search: "", ...overrides,
});

describe("Site reports", () => {
  it("includes only the selected day's permitted diary text after the machinery totals", () => {
    const db = createDemoSeed("");
    const note = db.defaultTrackingEntries.find(row => row.metricId === "daily-work-notes")!;
    const date = note.date;
    note.values = { works: "Set out piers\nChecked levels", remarks: "First line\nSecond line" };
    db.defaultTrackingEntries.push({ ...note, id: "offsite", projectId: "other", updatedAt: "2099-01-01",
      values: { works: "Different site" } });
    const daily = (from: string, viewIds: string[]) => prepareSiteReport({ db, projectId: site, viewIds },
      request("daily", { from, to: from }), true)!.report;
    const access = ["daily-machinery-usage", "daily-work-notes"];
    const saved = daily(date, access);
    expect(saved.sections.map(section => section.title)).toEqual(["Machinery usage", "Machinery usage totals", "Work Diary"]);
    expect(saved.sections.at(-1)?.rows).toEqual([[note.values.works, note.values.remarks]]);
    expect(JSON.stringify(saved)).not.toContain("diaryPhotos");
    const denied = daily(date, ["daily-machinery-usage"]);
    expect(denied.recordCount).toBe(saved.recordCount! - 1);
    for (const report of [denied, daily(shiftDay(date, -20), access)]) {
      expect(JSON.stringify(report)).not.toMatch(/Work Diary|Set out piers|Different site|First line/);
    }
  });

  it("counts the selected site's readable activity by record date without counting the daily cards or aggregate routes", () => {
    const db = createDemoSeed("");
    const day = "2031-12-07";
    const work = { ...db.customTrackingEntries[0], date: day };
    db.customTrackingEntries = [work];
    const whenSaved = "2031-12-08T04:00:00Z";
    const entry = (id: string, metricId: DefaultMetricId, values: Record<string, string>, projectId = site) => ({
      id, metricId, date: day, projectId, createdAt: whenSaved, updatedAt: whenSaved,
      definition: defaultMetricConfiguration(db, site, metricId), values: { date: day, ...values },
    });
    db.defaultTrackingEntries = [
      entry("usage", "daily-machinery-usage", { machineId: db.machines[0].id, status: "Not used" }),
      entry("cement-a", "cement", { type: "Received", quantity: "20" }),
      entry("cement-b", "cement", { type: "Consumed", quantity: "10" }),
      entry("other-site", "cement", { type: "Received", quantity: "3" }, "elsewhere"),
      entry("note", "daily-work-notes", { works: "Protected from double counting" }),
      entry("mark", "attendance", { status: "Present" }),
      entry("labour", "labour", { count: "6" }),
    ];
    const rows = (date: string, viewIds: string[] | null) => registerActivityRows({ db, projectId: site, viewIds }, date,
      registerActivityOptions(db, site, viewIds)).map(({ id, entries }) => [id, entries]);
    expect(rows(day, null)).toEqual([["cement", 2], ["work-log", 1]]);
    expect(rows(day, [`custom:${work.definitionId}`])).toEqual([["work-log", 1]]);
    expect(rows(day, ["daily-machinery-usage"])).toEqual([]);
    expect(rows(day, ["attendance", "daily-work-notes", "cement"])).toEqual([["cement", 2]]);
    expect(rows("2031-12-08", null)).toEqual([]);
    const target = new URL(dailyRecordHref("/cement", site, day, { registerActivity: "1" }), "https://constat.invalid");
    expect(target.searchParams.get("from")).toBe(day);
    expect(target.searchParams.get("to")).toBe(day);
    clearSiteRecordContext(target.searchParams);
    expect(target.search).toBe("");
    expect(dashboardReportHref(site, day, "/dashboard", true)).toContain(`reportDate=${day}&registerActivity=1`);
  });

  it("retires Earlier Daily Work reports and keeps dated Work Sheet exports quantity-only", () => {
    const db = createSeed("");
    const date = today();
    const stamp = `${date}T10:00:00Z`;
    db.defaultTrackingEntries.push({
      id: "qa-earlier-sheet", projectId: site, metricId: "work-log", date,
      definition: defaultMetricConfiguration(db, site, "work-log"),
      values: { date, description: "QA earlier sheet", quantity: "2", unit: "m³", remarks: "Saved note" },
      createdAt: stamp, updatedAt: stamp,
    });
    const context = { db, projectId: site, viewIds: ["work", "work-log"], canViewWorkValues: false };
    const options = siteReportOptions(db, site, context.viewIds, false);
    expect(options.map(option => option.id)).not.toContain("work");
    expect(options.map(option => option.id)).not.toContain("work-activity-types");
    expect(prepareSiteReport(context, request("work"))).toBeNull();
    expect(prepareSiteReport(context, request("work-activity-types"))).toBeNull();
    const oldSheet = prepareSiteReport(context, request("earlier-work-sheets"))!;
    const csv = csvReport(oldSheet.report);
    expect(csv).toContain('"QA earlier sheet","2","m³","Saved note"');
    expect(csv).not.toMatch(/₹|Rate \(|Total value of work/);
  });

  it("uses saved Machine types and dates, preserves missing types and scopes results to the selected site", () => {
    const db = createSeed("");
    const machine = db.machines[0];
    const stamp = "2026-11-08T18:40:00Z"; // 9 Nov in Kolkata
    db.machines = [{ ...machine, type: "Backhoe", createdAt: stamp }];
    db.machines.push({ ...machine, id: "another-site-machine", name: "Offsite only", projectId: "other", type: "Backhoe" });
    db.defaultTrackingEntries.push({
      id: "unknown-machine", projectId: site, createdAt: stamp, updatedAt: stamp, date: "2026-11-09",
      metricId: "machinery", definition: defaultMetricConfiguration(db, site, "machinery"),
      values: { name: "Looks like a tractor", status: "Active" },
    });
    const context = { db, projectId: site, viewIds: ["machinery"] };
    const saved = prepareSiteReport(context, request("machinery", { from: "2026-11-09", to: "2026-11-09", search: "Backhoe" }))!;
    expect(saved.report.recordCount).toBe(1);
    expect(saved.report.sections[0].columns).toEqual(["Sl. No.", "Machine", "Machine type", "Identification", "Meter unit", "Status"]);
    expect(saved.report.sections[0].rows[0].slice(1, 3)).toEqual([machine.name, "Backhoe"]);
    expect(csvReport(saved.report)).not.toContain("Offsite only");
    const missing = prepareSiteReport(context, request("machinery", { search: "Looks like a tractor" }))!;
    expect(missing.report.sections[0].rows[0].slice(1, 3)).toEqual(["Looks like a tractor", "—"]);
    expect(prepareSiteReport(context, request("machinery", { to: "2026-11-08" }))?.report.recordCount).toBe(0);
  });

  it("uses saved units and linked IDs for matching usage rows and report totals", () => {
    const db = createSeed("");
    const [first, second] = db.machines;
    first.meterUnit = "Kilometres";
    first.type = "Tracked loader";
    first.status = "Inactive";
    second.name = first.name;
    second.type = "Drilling rig";
    const definition = defaultMetricConfiguration(db, site, "daily-machinery-usage");
    const previous = "2026-11-08", recent = "2026-11-09";
    const entry = (id: string, date: string, machineId: string, unit: string, quantity: string, projectId = site) => ({
      id, projectId, date, metricId: "daily-machinery-usage" as const, definition,
      createdAt: `${date}T00:00:00Z`, updatedAt: `${date}T00:00:00Z`,
      values: { date, machineId, machineName: first.name, status: "Used", unit, quantity },
    });
    db.defaultTrackingEntries = [
      entry("hours", previous, first.id, "Hours", "10"),
      entry("distance", recent, first.id, "Kilometres", "120"),
      { ...entry("legacy-zero", recent, second.id, "", "0"), definition: { ...definition,
        parameters: definition.parameters.map(field => field.id === "quantity" ? { ...field, unit: "h" } : field) } },
      entry("cycles", recent, "archived", "cycles", "3"),
      entry("unknown-unit", recent, "archived", "", "7"),
      entry("offsite", recent, first.id, "Hours", "1000", "other-site"),
    ];
    const context = { db, projectId: site, viewIds: ["machinery", "daily-machinery-usage"] };
    const result = prepareSiteReport(context, request("daily-machinery-usage"))!;
    expect(result.report.sections[0].columns).toEqual(["Sl. No.", "Date", "Machine", "Machine type", "Opening meter", "Closing meter", "Usage"]);
    expect(result.report.recordCount).toBe(5);
    expect(result.totals.map(({ label, value }) => [label, value])).toEqual([
      ["Recorded hours", "10 h"], ["Recorded distance", "120 km"], ["Machines used", "3"], ["Recorded usage", "3 cycles"],
    ]);
    expect(machineryUsageTotals(db, site, "", "").filter(row => row.machineId === first.id)).toMatchObject([
      { unit: "Hours", quantity: 10 }, { unit: "Kilometres", quantity: 120 },
    ]);
    const selected = prepareSiteReport(context, request("daily-machinery-usage", { from: recent, search: "drilling rig" }))!;
    expect(selected.report.recordCount).toBe(1);
    expect(csvReport(selected.report)).toContain(`"${first.name}","Drilling rig","—","—","0 h"`);
    expect(selected.totals.map(total => total.value)).toEqual(["0 h", "—", "1"]);
    const onlyDistance = prepareSiteReport(context, request("daily-machinery-usage", { from: recent, filterId: first.id }))!;
    expect(onlyDistance.totals.map(total => total.value)).toEqual(["—", "120 km", "1"]);
    const none = prepareSiteReport(context, request("daily-machinery-usage", { search: "unmatched" }))!;
    expect(none.report.recordCount).toBe(0);
    expect(none.totals.map(total => total.value)).toEqual(["—", "—", "0"]);
    const restricted = prepareSiteReport({ ...context, viewIds: ["daily-machinery-usage"] }, request("daily-machinery-usage"))!;
    expect(restricted.report.sections[0].rows.map(row => row[3])).toEqual(Array(5).fill("—"));
    expect(restricted.totals).toEqual(result.totals);
    expect(prepareSiteReport(context, request("daily", { from: recent }), true)?.report.sections.at(-1)?.rows).toEqual([
      ["Recorded hours", "0 h"], ["Recorded distance", "120 km"], ["Machines used", "3"], ["Recorded usage", "3 cycles"],
    ]);
  });

  it("exports the latest site and unit valuation only with the separate rates grant", () => {
    const db = createDemoSeed("", "");
    const definition = db.customTrackingDefinitions.find(row => row.id === "demo-earth-work")!;
    const context = { db, projectId: site, viewIds: [`custom:${definition.id}`] };
    expect(siteReportOptions(db, site, context.viewIds, true).map(option => option.id)).toEqual(["daily", "work-log"]);
    expect(siteReportOptions(db, site, context.viewIds, false).map(option => option.id)).toEqual(["work-log"]);
    expect(prepareSiteReport(context, request("daily"))).toBeNull();
    expect(prepareSiteReport(context, request("accounts"))).toBeNull();
    expect(prepareSiteReport(context, request("work-log", { filterId: "outside-site" }))?.report.recordCount).toBe(0);
    const from = shiftDay(today(), -3);
    const to = today();
    const work = request("work-log", { from, to, filterId: definition.id });
    const result = prepareSiteReport(context, work)!;
    expect(result.report.recordCount).toBe(2);
    expect(result.totals.map(({ label, value }) => [label, value])).toEqual([["Quantity executed", "31.5 m³"]]);
    expect(csvReport(result.report)).not.toMatch(/285|₹|Rate|Value/);
    db.workItemRateEvents.push({ ...db.workItemRateEvents[0], id: "qa-latest-rate", rate: 250,
      effectiveAt: `${today()}T23:59:59.000Z` });
    const valued = prepareSiteReport({ ...context, canViewWorkValues: true }, work)!;
    const [summary] = workItemPricedTotalsForRange(definition, db.customTrackingEntries,
      workItemRatesForSite(db.workItemRateEvents, site), from, to);
    expect(summary.value).toBe(7875);
    expect(valued.totals.map(({ label, value }) => [label, value])).toEqual([
      ["Quantity executed", "31.5 m³"], ["Total value of work recorded", "₹7,875"],
    ]);
    expect(valued.report.sections[0].rows.map(row => row.slice(-2))).toEqual([["₹250", "₹3,000"], ["₹250", "₹4,875"]]);
    expect(csvReport(valued.report)).toContain('"Total value of work recorded","₹7,875"');
    expect(csvReport(prepareSiteReport(context, work)!.report)).not.toContain("₹250");
    const daily = prepareSiteReport({ ...context, canViewWorkValues: true }, request("daily", { from: to }), true)!;
    expect(daily.totals).toContainEqual(expect.objectContaining({ label: "Total value of work recorded", value: "₹3,000" }));
    const quantityOnly = prepareSiteReport(context, request("daily", { from: to }), true)!;
    expect(csvReport(quantityOnly.report)).not.toContain("₹");
  });

  it("uses the selected employee's saved marks and distinguishes an unmarked day", () => {
    const db = createSeed("");
    const picked = db.employees[0];
    const date = "2026-11-08";
    db.attendance = [
      { id: "present", projectId: site, employeeId: picked.id, date, status: "Present", notes: "", createdAt: picked.createdAt, updatedAt: picked.updatedAt },
      { id: "absent", projectId: site, employeeId: picked.id, date: "2026-11-09", status: "Absent", notes: "", createdAt: picked.createdAt, updatedAt: picked.updatedAt },
      { id: "other", projectId: site, employeeId: db.employees[1].id, date: "2026-11-10", status: "Absent", notes: "", createdAt: picked.createdAt, updatedAt: picked.updatedAt },
    ];
    const result = prepareSiteReport({ db, projectId: site, viewIds: ["attendance"], attendancePeople: [picked] },
      request("attendance", { filterId: picked.id }))!;
    expect(result.report.sections[0].rows.map(row => row[2])).toEqual(["Not recorded", "Absent", "Present"]);
    expect(result.report.filters).toEqual([{ label: "Employee", value: picked.name }]);
    expect(result.totals.map(total => total.value)).toEqual(["1 employee-days", "1 employee-days"]);
  });

  it("retains older expense fields without adding unlike amounts to the rupee total", () => {
    const db = createSeed("");
    const expense = db.accounts.find(row => row.type === "Expense")!;
    db.accounts = [expense];
    const config = defaultMetricConfiguration(db, site, "accounts");
    db.defaultTrackingEntries.push({
      id: "old-expense", projectId: site, metricId: "accounts", date: expense.date,
      createdAt: expense.createdAt, updatedAt: expense.updatedAt,
      definition: { ...config, parameters: config.parameters.map(field => field.id === "amount" ?
        { ...field, name: "Earlier amount", unit: "EUR" } : field) },
      values: { type: "Expense", description: "Older expenses", amount: "10", photo: "private/bill/path" },
    });
    const result = prepareSiteReport({ db, projectId: site, viewIds: ["accounts"] }, request("accounts"))!;
    expect(result.report.recordCount).toBe(2);
    expect(result.report.sections[1].rows[0][2]).toContain("Earlier amount: 10 EUR");
    expect(result.totals[0].label).toBe("Total expenses with recorded rupee amounts");
    expect(csvReport(result.report)).not.toContain("private/bill/path");
  });
});
