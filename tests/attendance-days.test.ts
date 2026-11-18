import { describe, expect, it } from "vitest";
import { attendanceDayGroups, attendanceDays } from "../src/lib/attendance-days";
import { createSeed } from "../src/lib/seed";

describe("attendance day rows", () => {
  it("counts only saved statuses by date and keeps inactive employees' history", () => {
    const db = createSeed("data:image/png;base64,test");
    const original = db.attendance[0];
    const records = [
      { ...original, id: "old-present", date: "2026-10-03", status: "Present" as const },
      { ...original, id: "old-absent", employeeId: "former-employee", date: "2026-10-03", status: "Absent" as const },
      { ...original, id: "new-present", date: "2026-10-04", status: "Present" as const },
      { ...original, id: "other-site", projectId: "other-site", date: "2026-10-04" },
    ];
    const days = attendanceDays(records, original.projectId, "2026-10-01", "2026-10-31");
    expect(days.map(day => [day.date, day.present, day.absent])).toEqual([
      ["2026-10-04", 1, 0],
      ["2026-10-03", 1, 1],
    ]);
    expect(days[1].entries.map(entry => entry.employeeId)).toContain("former-employee");
    expect(attendanceDays(records, original.projectId, "2026-10-04", "2026-10-04")).toHaveLength(1);
  });
  it("groups saved marks by stable employee classification and leaves missing history unclassified", () => {
    const db = createSeed("data:image/png;base64,test");
    const base = db.attendance[0];
    const entries = [
      { ...base, id: "one", employeeId: "technical", status: "Present" as const },
      { ...base, id: "two", employeeId: "nontechnical", status: "Absent" as const },
      { ...base, id: "three", employeeId: "removed", status: "Present" as const },
    ];
    const day = attendanceDays(entries, base.projectId, base.date, base.date)[0];
    const roster = [
      { id: "technical", employeeType: "Technical" as const, status: "Active" as const },
      { id: "nontechnical", employeeType: "Non-Technical" as const, status: "Inactive" as const },
      { id: "unmarked", employeeType: "Non-Technical" as const, status: "Active" as const },
    ];
    expect(attendanceDayGroups(day, roster, true)).toEqual({
      technical: { present: 1, absent: 0, notMarked: 0 },
      nonTechnical: { present: 0, absent: 1, notMarked: 1 },
      unknown: { present: 1, absent: 0, notMarked: null },
    });
    expect(attendanceDayGroups(day, roster, false).nonTechnical.notMarked).toBeNull();
    expect(day.present).toBe(2);
  });
});
