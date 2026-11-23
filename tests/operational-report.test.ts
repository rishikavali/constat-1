import { describe, expect, it } from "vitest";
import { csvReport, type OperationalReport } from "@/lib/operational-report";
import { dailySiteOperationalReport } from "@/lib/daily-report";
import { createDemoSeed } from "@/lib/seed";
import { DEMO_PROJECT_ID } from "@/lib/demo-sample";
import { shiftDay, today } from "@/lib/format";

describe("operational reports", () => {
  it("quotes separators, newlines and spreadsheet formulas without changing real numeric cells", () => {
    const report: OperationalReport = { title: "Site records", site: "QA site", period: "Today", sections: [{
      columns: ["Description", "Quantity", "Unit"],
      rows: [['  =SUM("1","2")', 0, "m³"], ["\t+1+2", -3, "kg"], ["line 1\nline 2", 1, "pack"]],
    }] };
    const csv = csvReport(report);
    expect(csv).toContain(`"'  =SUM(""1"",""2"")","0","m³"`);
    expect(csv).toContain(`"'\t+1+2","-3","kg"`);
    expect(csv).toContain('"line 1\nline 2","1","pack"');
  });

  it("reports a saved zero separately from missing daily data and excludes ungranted metrics", () => {
    const db = createDemoSeed("");
    const date = today();
    db.labour.find(row => row.date === date)!.count = 0;
    const report = dailySiteOperationalReport(db, DEMO_PROJECT_ID, date, ["labour"]);
    expect(report.sections).toEqual([{ title: "Labour", columns: ["Measure", "Workers"], rows: [["Labour count", 0]] }]);
    expect(dailySiteOperationalReport(db, DEMO_PROJECT_ID, shiftDay(date, -20), ["labour"]).sections[0].rows)
      .toEqual([["Labour count", "Not recorded"]]);
  });
});
