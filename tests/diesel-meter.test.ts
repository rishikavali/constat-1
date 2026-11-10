import { describe, expect, it } from "vitest";
import {
  dieselEntryMeterUnit,
  dieselMeterHistory,
  dieselMeterReadingLabel,
  explicitDieselMeterUnit,
  lowerMeterReadingWarning,
  previousDieselMeterReading,
} from "@/lib/diesel-meter";
import type { Database } from "@/lib/models";

const site = "site-a";
const machine = "excavator-01";
const log = (id: string, date: string, meterReading: number, meterUnit = "Hours", projectId = site, machineId = machine) => ({
  id, projectId, machineId, date, meterReading, meterUnit,
  createdAt: `${date}T09:00:00.000Z`,
});

describe("Diesel previous meter reading", () => {
  it("uses only the latest earlier date for the same site and machine", () => {
    const records = [
      log("older", "2026-11-07", 1230),
      log("previous", "2026-11-08", 1248),
      log("same-day", "2026-11-09", 1250),
      log("later", "2026-11-10", 1260),
      log("other-machine", "2026-11-08", 300, "Hours", site, "truck"),
      log("other-site", "2026-11-08", 400, "Hours", "site-b"),
    ];
    expect(previousDieselMeterReading(records, site, machine, "2026-11-09")?.id).toBe("previous");
    expect(previousDieselMeterReading(records, site, machine, "2026-11-09", "previous")?.id).toBe("older");
    expect(previousDieselMeterReading(records, site, machine, "2026-11-07")).toBeUndefined();
  });

  it("preserves zero and warns only for a valid lower number in the same unit", () => {
    const previous = log("zero", "2026-11-08", 0);
    expect(previousDieselMeterReading([previous], site, machine, "2026-11-09")?.meterReading).toBe(0);
    expect(lowerMeterReadingWarning(1238, "Hours", { meterReading: 1248, meterUnit: "Hours" })).toBe(true);
    expect(lowerMeterReadingWarning(1248, "Hours", { meterReading: 1248, meterUnit: "Hours" })).toBe(false);
    expect(lowerMeterReadingWarning(1254, "Hours", { meterReading: 1248, meterUnit: "Hours" })).toBe(false);
    expect(lowerMeterReadingWarning(NaN, "Hours", { meterReading: 1248, meterUnit: "Hours" })).toBe(false);
    expect(lowerMeterReadingWarning(-1, "Hours", { meterReading: 1248, meterUnit: "Hours" })).toBe(false);
    expect(lowerMeterReadingWarning(1238, "Hours", { meterReading: 1248, meterUnit: "Kilometres" })).toBe(false);
    expect(lowerMeterReadingWarning(1238, "Hours", { meterReading: 1248, meterUnit: "" })).toBe(false);
  });

  it("snapshots a chosen machine unit, while keeping old edits and generic defaults unset", () => {
    const selected = { id: machine, meterUnit: "Hours" as const };
    expect(explicitDieselMeterUnit("machine meter")).toBe("");
    expect(dieselEntryMeterUnit(selected, "Kilometres", machine)).toBe("Hours");
    expect(dieselEntryMeterUnit({ id: machine, meterUnit: "" }, "hours", machine)).toBe("hours");
    expect(dieselEntryMeterUnit(selected, "Kilometres", machine, { machineId: machine, meterUnit: "" })).toBe("");
  });

  it("shows the resolved unit without replacing a configured field name", () => {
    expect(dieselMeterReadingLabel("Meter reading", "Hours")).toBe("Meter reading (hours)");
    expect(dieselMeterReadingLabel("Odometer", "Kilometres")).toBe("Odometer (kilometres)");
    expect(dieselMeterReadingLabel("Meter reading", "")).toBe("Meter reading");
  });

  it("includes authorized versioned Diesel readings with their saved unit, without treating blanks as zero", () => {
    const db = {
      diesel: [log("legacy", "2026-11-07", 1200)],
      defaultTrackingEntries: [
        { id: "versioned", projectId: site, metricId: "diesel", date: "2026-11-08", createdAt: "2026-11-08T09:00:00Z",
          values: { machineId: machine, meterReading: "1248" }, meterUnit: "Hours", definition: { parameters: [] } },
        { id: "blank", projectId: site, metricId: "diesel", date: "2026-11-09", createdAt: "2026-11-09T09:00:00Z",
          values: { machineId: machine, meterReading: "" }, definition: { parameters: [] } },
      ],
    } as unknown as Pick<Database, "diesel" | "defaultTrackingEntries">;
    const previous = previousDieselMeterReading(dieselMeterHistory(db), site, machine, "2026-11-10");
    expect(previous).toMatchObject({ id: "versioned", meterReading: 1248, meterUnit: "Hours" });
    expect(dieselMeterHistory(db).some((entry) => entry.id === "blank")).toBe(false);
  });
});
