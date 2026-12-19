import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createSeed } from "../src/lib/seed";
import { emptyDatabase, type Database } from "../src/lib/models";
import {
  todayOnSiteItems,
  mostUrgentSiteIssue,
  type TodayLoadStates,
} from "../src/lib/today-on-site";
import { TodayOnSite } from "../src/components/today-on-site";
import { siteTrackingWorkspace } from "../src/lib/tracking-workspace";

const date = "2026-10-12";
const seed = () => createSeed("data:image/png;base64,test");
const site = "project-demo";
const ready: TodayLoadStates = {
  workforce: "ready",
  dailyWork: "ready",
  costs: "ready",
  materials: "ready",
  customTracking: "ready",
  issues: "ready",
};
function unused(): Database {
  const db = seed();
  return { ...emptyDatabase(), companies: db.companies, projects: db.projects };
}
function render(db: Database, states = ready, hasSiteRecords = true) {
  return renderToStaticMarkup(
    createElement(TodayOnSite, {
      db,
      states,
      hasSiteRecords,
      projectId: site,
      date,
      onRetry: vi.fn(),
    }),
  );
}
function text(html: string) {
  return html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'");
}
describe("Today on site", () => {
  it("uses records for this site and today, including saved zero and absent attendance", () => {
    const db = unused();
    const defaults = seed();
    db.attendance = [{ ...defaults.attendance[0], date, status: "Absent" }];
    db.labour = [{ ...defaults.labour[0], date, count: 0 }];
    db.workLogs = [{ ...defaults.workLogs[0], date }];
    db.diesel = [{ ...defaults.diesel[0], date: "2026-10-11" }];
    db.transactions = [
      { ...defaults.transactions[0], date, projectId: "another-site" },
    ];
    const items = todayOnSiteItems(db, site, date);
    expect(
      items.filter((item) => item.recorded).map((item) => item.id),
    ).toEqual(["attendance", "labour"]);
    const html = render(db);
    expect(text(html)).toContain("All caught up for today");
    expect(text(html).match(/Recorded today/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Review Daily labour count"');
    expect(html).not.toContain('class="today-on-site-items"');
    expect(text(html).match(/No entry today/g)).toHaveLength(3);
    expect(text(html)).not.toMatch(/overdue|incomplete|missing/i);
  });
  it("puts daily entries needing attention before the quieter recorded and optional summaries", () => {
    const db = unused();
    db.attendance = [{ ...seed().attendance[0], date }];
    const html = render(db);
    expect(html).toContain('aria-label="Open Daily labour count"');
    expect(html.indexOf('aria-label="Open Daily labour count"')).toBeLessThan(
      html.indexOf('aria-label="Review Daily Attendance"'),
    );
    expect(html.indexOf('aria-label="Open Daily labour count"')).toBeLessThan(
      html.indexOf('aria-label="Optional site entries"'),
    );
    expect(text(html)).not.toContain("All caught up");
    expect(text(html).match(/Not recorded today/g)).toHaveLength(1);
  });
  it("shows only the most urgent unresolved issue for this site, regardless of its date", () => {
    const db = unused();
    const base = seed().issues[0];
    db.issues = [
      {
        ...base,
        id: "recent",
        title: "Recent critical",
        date,
        status: "Open",
        severity: "Critical",
      },
      {
        ...base,
        id: "high",
        title: "Older high",
        date: "2026-08-01",
        status: "Open",
        severity: "High",
      },
      {
        ...base,
        id: "old",
        title: "Older critical",
        date: "2026-09-01",
        status: "In Progress",
        severity: "Critical",
      },
      {
        ...base,
        id: "resolved",
        title: "Resolved critical",
        date: "2026-08-01",
        status: "Resolved",
        severity: "Critical",
      },
      {
        ...base,
        id: "foreign",
        title: "Other site's issue",
        date: "2026-07-01",
        projectId: "another-site",
        status: "Open",
        severity: "Critical",
      },
    ];
    const before = JSON.stringify(db.issues);
    expect(mostUrgentSiteIssue(db, site)?.id).toBe("old");
    const html = render(db);
    expect(html).toContain('href="/issues?issue=old"');
    expect(text(html)).toContain("CriticalOlder critical");
    expect(text(html)).not.toMatch(
      /Recent critical|Older high|Resolved critical|Other site's issue/,
    );
    expect(JSON.stringify(db.issues)).toBe(before);
  });
  it("keeps issue absence compact, respects site settings and does not mislabel failed reads", () => {
    const db = unused();
    expect(text(render(db))).toContain("No open site issues.");
    const error = render(db, { ...ready, issues: "error" });
    expect(text(error)).toContain("Site issues could not be loaded.");
    expect(text(error)).toContain("Retry issues");
    expect(text(error)).not.toContain("No open site issues.");
    db.trackingWorkspaces = [
      { ...siteTrackingWorkspace(db, site), hiddenItems: ["issues"] },
    ];
    expect(render(db)).not.toContain('aria-label="Current site issue"');
  });
  it("keeps enabled entry destinations and marks optional absence neutrally", () => {
    const html = render(unused());
    for (const route of [
      "attendance",
      "labour",
      "diesel",
      "steel",
      "accounts",
    ])
      expect(html).toContain(`href="/${route}"`);
    expect(text(html).match(/Not recorded today/g)).toHaveLength(2);
    expect(text(html).match(/No entry today/g)).toHaveLength(3);
    expect(html).not.toContain('class="stat"');
  });
  it("respects individually hidden items and hidden groups without reading another site's configuration", () => {
    const db = unused();
    db.trackingWorkspaces = [
      {
        ...siteTrackingWorkspace(db, site),
        hiddenItems: ["labour", "work"],
        hiddenGroups: ["Machinery"],
      },
    ];
    expect(todayOnSiteItems(db, site, date).map((item) => item.id)).toEqual([
      "attendance",
      "materials",
      "accounts",
    ]);
    expect(todayOnSiteItems(db, "another-site", date)).toHaveLength(5);
    const html = render(db);
    expect(html).not.toContain('href="/diesel"');
    expect(html).not.toContain('href="/labour"');
    expect(html).not.toContain('href="/work"');
  });
  it("gives a new site one clear first action and no numeric placeholders", () => {
    const html = render(unused(), ready, false);
    expect(text(html)).toContain(
      "Your site is ready. Add your first entry to see activity and trends here.",
    );
    expect(html).toContain('class="btn btn-secondary" href="/attendance"');
    expect(html).not.toContain('class="today-on-site-items"');
    expect(text(html)).not.toMatch(/\b0\b/);
  });
  it("never turns a failed or pending read into an empty status, even with stale records", () => {
    const db = seed();
    const failed = render(db, { ...ready, workforce: "error" });
    expect(text(failed).match(/Could not load entries/g)).toHaveLength(2);
    expect(failed).toContain('role="alert"');
    expect(failed).toContain('aria-label="Retry Daily Attendance"');
    const loading = render(unused(), { ...ready, workforce: "loading" });
    expect(text(loading).match(/Loading…/g)).toHaveLength(2);
    expect(text(loading)).not.toContain("Not recorded today");
    const newFailed = render(unused(), { ...ready, dailyWork: "error" }, false);
    expect(text(newFailed)).toContain("Today's entry status is unavailable.");
    expect(text(newFailed)).not.toContain("No entry today");
    expect(text(newFailed)).toContain("Retry Daily Work");
  });
  it("waits for site configuration and has a compact all-disabled state", () => {
    const db = unused();
    expect(render(db, { ...ready, customTracking: "loading" })).not.toContain(
      'href="/attendance"',
    );
    const error = render(db, { ...ready, customTracking: "error" });
    expect(error).toContain('role="alert"');
    expect(text(error)).not.toContain("No entry today");
    db.trackingWorkspaces = [
      {
        ...siteTrackingWorkspace(db, site),
        hiddenGroups: [
          "Machinery",
          "Attendance",
          "Materials",
          "Site Operations",
          "Accounts",
          "Daily Work",
        ],
      },
    ];
    const html = render(db);
    expect(text(html)).toContain("No daily tracking items are enabled");
    expect(html).not.toContain('href="/custom-tracking"');
  });
});
