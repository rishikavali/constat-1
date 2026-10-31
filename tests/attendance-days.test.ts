import { describe, expect, it } from "vitest";
import { attendanceDays } from "../src/lib/attendance-days";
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
});
