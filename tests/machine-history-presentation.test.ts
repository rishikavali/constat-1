import { describe, expect, it } from "vitest";
import { createSeed } from "@/lib/seed";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { machineIdentity } from "@/lib/machine-register";
import { machineryUsageDrafts, machineryUsageTotals, machineryUsageValues, previousMachineryClosing } from "@/lib/machinery-usage";
import { dailyReportActivity, dailySiteOperationalReport } from "@/lib/daily-report";
import { prepareSiteReport } from "@/lib/site-reports";
import type { VersionedTrackingEntry } from "@/lib/versioned-tracking";

function fixture() {
  const db = createSeed("");
  const machine = db.machines[0];
  const site = machine.projectId;
  machine.name = "Swaraj";
  machine.type = "Tractor";
  machine.meterUnit = "Kilometres";
  const entry: VersionedTrackingEntry = {
    id: "historical-usage", projectId: site, date: "2026-11-10", metricId: "daily-machinery-usage",
    definition: defaultMetricConfiguration(db, site, "daily-machinery-usage"),
    createdAt: "2026-11-10T09:00:00Z", updatedAt: "2026-11-10T09:00:00Z",
    values: { machineId: machine.id, machineName: "gfhjk", status: "Used", method: "Meter readings",
      unit: "Hours", opening: "56", closing: "58", quantity: "2", remarks: "" },
  };
  db.defaultTrackingEntries = [entry];
  return { db, machine, site, entry };
}

describe("machine history presentation", () => {
  it("uses the current name across summaries and reports while retaining historical labels and units", () => {
    const { db, machine, site, entry } = fixture();
    const before = structuredClone(entry);
    expect(machineIdentity(machine, entry.values.machineName)).toEqual({ name: "Swaraj", recordedName: "gfhjk" });
    expect(machineryUsageTotals(db, site, "", "")).toMatchObject([{ machineName: "Swaraj", unit: "Hours", quantity: 2 }]);
    expect(dailyReportActivity(db, site, entry.date, null).machinery).toMatchObject([{ name: "Swaraj", unit: "h", quantity: 2 }]);
    expect(dailySiteOperationalReport(db, site, entry.date, null).sections.find(row => row.title === "Machinery usage")?.rows)
      .toEqual([["Swaraj\nRecorded as gfhjk", "Tractor", "2", "h"]]);
    for (const search of ["Swaraj", "gfhjk"]) {
      const report = prepareSiteReport({ db, projectId: site, viewIds: null }, {
        id: "daily-machinery-usage", from: "", to: "", period: "All time", filterId: machine.id, search,
      })!;
      expect(report.choices).toEqual([{ id: machine.id, label: "Swaraj" }]);
      expect(report.report.recordCount).toBe(1);
      expect(report.report.sections[0].rows[0][2]).toBe("Swaraj\nRecorded as gfhjk");
      expect(report.report.sections[0].rows[0].at(-1)).toBe("2 h");
    }
    const draft = machineryUsageDrafts(db, site, entry.date).find(row => row.machineId === machine.id)!;
    expect(machineryUsageValues(draft, entry.date)).toMatchObject({ machineName: "gfhjk", unit: "Hours" });
    expect(entry).toEqual(before);
  });

  it("falls back to saved names when a machine is missing, inaccessible or from another site", () => {
    const { db, machine, site, entry } = fixture();
    expect(dailyReportActivity(db, site, entry.date, ["daily-machinery-usage"]).machinery[0].name).toBe("gfhjk");
    machine.projectId = "other-site";
    expect(machineryUsageTotals(db, site, "", "")[0].machineName).toBe("gfhjk");
    expect(machineIdentity(undefined, "").name).toBe("Historical machine");
  });

  it("uses authorized fleet names for usage-only views and reports without exposing machine details", () => {
    const { db, machine, site, entry } = fixture();
    const viewIds = ["daily-machinery-usage"];
    const fleetNames = new Map([[machine.id, "Swaraj"]]);
    expect(dailyReportActivity(db, site, entry.date, viewIds, fleetNames).machinery)
      .toMatchObject([{ name: "Swaraj", type: "—", quantity: 2, unit: "h" }]);
    expect(dailySiteOperationalReport(db, site, entry.date, viewIds, fleetNames).sections.find(row => row.title === "Machinery usage")?.rows)
      .toEqual([["Swaraj\nRecorded as gfhjk", "—", "2", "h"]]);
    for (const search of ["Swaraj", "gfhjk"]) {
      const report = prepareSiteReport({ db, projectId: site, viewIds, fleetNames }, {
        id: "daily-machinery-usage", from: "", to: "", period: "All time", filterId: machine.id, search,
      })!;
      expect(report.choices).toEqual([{ id: machine.id, label: "Swaraj" }]);
      expect(report.report.recordCount).toBe(1);
      expect(report.report.sections[0].rows[0].slice(2)).toEqual(["Swaraj\nRecorded as gfhjk", "—", "56", "58", "2 h"]);
    }
  });
});

describe("previous machinery closing reference", () => {
  it("selects the latest earlier reading for this machine, site and recorded unit", () => {
    const { db, machine, site, entry } = fixture();
    const copy = (id: string, date: string, changes: Partial<VersionedTrackingEntry["values"]> = {}, projectId = site) => ({
      ...entry, id, date, projectId, values: { ...entry.values, ...changes },
    } as VersionedTrackingEntry);
    db.defaultTrackingEntries.push(
      copy("older", "2026-11-08", { closing: "40" }),
      copy("same-day", "2026-11-11", { closing: "90" }),
      copy("future", "2026-11-12", { closing: "100" }),
      copy("distance", "2026-11-10", { unit: "Kilometres", closing: "200" }),
      copy("offsite", "2026-11-10", { closing: "999" }, "other-site"),
      copy("another-machine", "2026-11-10", { machineId: "other-machine", closing: "888" }),
      copy("direct", "2026-11-10", { method: "Direct entry", closing: "777" }),
      copy("not-used", "2026-11-10", { status: "Not used", closing: "666" }),
      copy("blank", "2026-11-10", { closing: " " }),
      copy("invalid", "2026-11-10", { closing: "NaN" }),
      copy("negative", "2026-11-10", { closing: "-1" }),
    );
    expect(previousMachineryClosing(db, site, machine.id, "2026-11-11", "Hours"))
      .toEqual({ date: entry.date, closing: 58, unit: "Hours" });
    expect(previousMachineryClosing(db, site, machine.id, "2026-11-11", "Kilometres"))
      .toEqual({ date: entry.date, closing: 200, unit: "Kilometres" });
    expect(previousMachineryClosing(db, site, machine.id, "2026-11-08", "Hours")).toBeNull();
    expect(previousMachineryClosing(db, site, machine.id, "2026-11-11", "")).toBeNull();
    const draft = machineryUsageDrafts(db, site, "2026-11-13").find(row => row.machineId === machine.id)!;
    expect(draft).toMatchObject({ opening: "", closing: "", status: "Not recorded" });
  });

  it("retains zero and normalizes historical h/km unit labels", () => {
    const { db, machine, site, entry } = fixture();
    entry.values.unit = "h";
    entry.values.closing = "0";
    expect(previousMachineryClosing(db, site, machine.id, "2026-11-11", "Hours")?.closing).toBe(0);
    expect(previousMachineryClosing(db, site, machine.id, "2026-11-11", "Kilometres")).toBeNull();
  });
});
