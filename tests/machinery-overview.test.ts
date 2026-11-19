import { describe, expect, it } from "vitest";
import { createSeed } from "../src/lib/seed";
import { compareMachineSummary, machineAverageMileage, machineDieselTotals, machineSummaryDisambiguator } from "../src/lib/machinery-overview";

describe("Machinery group summary", () => {
  it("aggregates each machine independently within the selected site and period", () => {
    const db = createSeed("data:image/png;base64,test");
    const site = db.projects[0].id;
    const otherSite = "another-site";
    const base = db.diesel[0];
    db.diesel = [
      { ...base, id: "a", projectId: site, machineId: "machine-a", date: "2026-11-18", litres: 40, amount: 4000 },
      { ...base, id: "b", projectId: site, machineId: "machine-a", date: "2026-11-19", litres: 20, amount: 0 },
      { ...base, id: "c", projectId: site, machineId: "machine-b", date: "2026-11-19", litres: 10, amount: 800 },
      { ...base, id: "old", projectId: site, machineId: "machine-a", date: "2026-11-01", litres: 100, amount: 9000 },
      { ...base, id: "other", projectId: otherSite, machineId: "machine-a", date: "2026-11-19", litres: 500, amount: 50000 },
    ];
    const summary = machineDieselTotals(db, site, "2026-11-18", "2026-11-19");
    expect(summary.byMachine.get("machine-a")).toMatchObject({ litres: 60, cost: 4000, records: 2 });
    expect(summary.byMachine.get("machine-b")).toMatchObject({ litres: 10, cost: 800, records: 1 });
    expect(summary.all).toMatchObject({ litres: 70, cost: 4800, records: 3 });
    expect(machineDieselTotals(db, site, "2026-11-19", "2026-11-19").all.litres).toBe(30);
  });

  it("uses period totals for both mileage formulas and handles missing or zero denominators", () => {
    const diesel = { machineId: "machine-a", litres: 85, cost: 0, records: 2 };
    expect(machineAverageMileage("Hours", 5, { ...diesel, litres: 100, cost: 10300 })).toBe(20);
    expect(machineAverageMileage("Hours", 15, diesel)).toBeCloseTo(85 / 15);
    expect(machineAverageMileage("Kilometres", 42, { ...diesel, litres: 20 })).toBe(2.1);
    expect(machineAverageMileage("Hours", 0, diesel)).toBeNull();
    expect(machineAverageMileage("Kilometres", 42, { ...diesel, litres: 0 })).toBeNull();
    expect(machineAverageMileage("Hours", 15)).toBeNull();
    expect(machineAverageMileage("Hours", 15, { ...diesel, records: 0 })).toBeNull();
  });

  it("keeps a missing saved cost distinct from a genuine zero", () => {
    const db = createSeed("data:image/png;base64,test");
    const site = db.projects[0].id;
    const base = db.diesel[0];
    db.diesel = [
      { ...base, id: "zero", projectId: site, machineId: "a", amount: 0, costPerLitre: 0 },
      { ...base, id: "missing", projectId: site, machineId: "b", amount: null, costPerLitre: Number.NaN },
    ];
    const summary = machineDieselTotals(db, site, "", "");
    expect(summary.byMachine.get("a")?.cost).toBe(0);
    expect(summary.byMachine.get("b")?.cost).toBeNull();
    expect(summary.all.cost).toBeNull();
  });

  it("orders matching names by identification then stable ID without merging them", () => {
    const machines = [
      { id: "b", name: "Schwing", identification: "MX-02" },
      { id: "c", name: "excavator", identification: "EX-01" },
      { id: "a", name: "Schwing", identification: "MX-01" },
      { id: "d", name: "Schwing", identification: "MX-01" },
    ];
    expect(machines.sort(compareMachineSummary).map(machine => machine.id)).toEqual(["c", "a", "d", "b"]);
  });

  it("distinguishes separate machines even when their names and identifications match", () => {
    const machines = [
      { id: "46d3ed39-1abb", name: "Schwing", identification: "TG13Z0873" },
      { id: "9d9dffb3-ac50", name: "Schwing", identification: "TG13Z0873" },
      { id: "other", name: "Excavator", identification: "EX-01" },
    ];
    expect(machineSummaryDisambiguator(machines[0], machines)).toBe("TG13Z0873 · ID 46d3ed39");
    expect(machineSummaryDisambiguator(machines[1], machines)).toBe("TG13Z0873 · ID 9d9dffb3");
    expect(machineSummaryDisambiguator(machines[2], machines)).toBeNull();
  });
});
