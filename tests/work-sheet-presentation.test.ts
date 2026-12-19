import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDemoSeed, createSeed } from "@/lib/seed";
import { DEMO_EARTH_WORK_ID } from "@/lib/demo-sample";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { WorkSheetPage } from "@/components/work-sheet";
import { WorkValueTable } from "@/components/work-value-table";
import { customMetricSnapshot, type CustomTrackingDefinition, type CustomTrackingEntry } from "@/lib/custom-tracking";
import { WORK_QUANTITY, WORK_REMARKS, WORK_REMOVED } from "@/lib/work-sheet";

const site = "project-demo";
const state = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof createSeed>,
  role: "Super Admin",
  readOnly: false,
  trackingViewMetricIds: null as string[] | null,
  trackingMetricIds: null as string[] | null,
}));
vi.mock("@/components/store", () => ({ useStore: () => state }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/register", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/reporting-period", () => ({
  useLinkedReportingPeriod: () => {},
  useReportingPeriod: () => ({ from: "", to: "", period: { preset: "All time" } }),
  ReportingDateRange: () => null,
  openReportingPeriodSelector: () => {},
}));

const render = () => renderToStaticMarkup(createElement(WorkSheetPage, { projectId: site, onOpenHistory: () => {} }));

describe("Work Sheet active and historical presentation", () => {
  beforeEach(() => {
    state.db = createSeed("data:image/png;base64,test");
    state.trackingViewMetricIds = null;
    state.trackingMetricIds = null;
  });

  it("keeps recorded precision in Work Sheet rows and trims insignificant zeros", () => {
    state.db = createDemoSeed("data:image/png;base64,test");
    const rows = state.db.customTrackingEntries.filter(entry => entry.definitionId === DEMO_EARTH_WORK_ID);
    ["3.4060", "56.000", "0.0000007"].forEach((value, index) => {
      rows[index].values![WORK_QUANTITY] = value;
    });
    const html = render();
    for (const quantity of ["3.406", "56", "0.0000007"]) expect(html).toContain(`<strong>${quantity}</strong>`);
  });

  it.each([
    { quantities: ["3.406", "3.500"], displayed: "6.906", value: "₹5,66,292" },
    { quantities: ["0.1", "0.2"], displayed: "0.3", value: "₹24,600" },
    { quantities: ["55.025", "0.975"], displayed: "56", value: "₹45,92,000" },
    { quantities: ["0.0000001", "0.0000002"], displayed: "0.0000003", value: "₹0.02" },
  ])("shows $displayed in both summary layouts with or without rate access", ({ quantities, displayed, value }) => {
    const db = createDemoSeed("data:image/png;base64,test");
    const definition = db.customTrackingDefinitions.find(item => item.id === DEMO_EARTH_WORK_ID)!;
    definition.name = "Steel";
    definition.parameters!.find(field => field.id === WORK_QUANTITY)!.unit = "tonnes";
    const source = db.customTrackingEntries.find(entry => entry.definitionId === definition.id)!;
    const entries = quantities.map((quantity, index) => ({
      ...source, id: String(index), definition: customMetricSnapshot(definition),
      values: { ...source.values, [WORK_QUANTITY]: quantity },
    }));
    const rateEvents = [{ id: "rate", projectId: site, definitionId: definition.id, unit: "tonnes",
      rate: 82000, effectiveAt: source.createdAt }];
    const items = [{ id: definition.id, label: definition.name, href: "/work-log", definition }];
    for (const dashboardSummary of [true, false]) {
      for (const canViewValues of [true, false]) {
        const html = renderToStaticMarkup(createElement(WorkValueTable, {
          items, entries, rateEvents, dashboardSummary, canViewValues, canEditRates: false,
        }));
        expect(html).toContain(`<strong>${displayed}</strong>`);
        expect(html).toContain(`<dd>${displayed}</dd>`);
        expect(html).toContain("tonnes");
        if (canViewValues) expect(html).toContain(value);
        else expect(html).not.toContain("₹");
      }
    }
  });

  it("shows the empty active sheet while keeping permitted earlier sheets accessible", () => {
    state.db.defaultTrackingEntries.push({
      id: "earlier-row", projectId: site, metricId: "work-log",
      definition: defaultMetricConfiguration(state.db, site, "work-log"),
      date: "2026-10-01",
      values: { date: "2026-10-01", description: "Earlier excavation", quantity: "3", unit: "m³", remarks: "" },
      createdAt: "2026-10-01T08:00:00.000Z", updatedAt: "2026-10-01T08:00:00.000Z",
    });
    const html = render();
    expect(html).toContain("No work items yet");
    expect(html).toContain("Earlier dated sheets");
    expect(html).not.toContain("Earlier excavation");
    expect(html).not.toContain("Earlier sheets remain available");
    state.trackingViewMetricIds = [];
    expect(render()).not.toContain("Earlier dated sheets");
  });

  it("renders the same quantity but no valuation markup without the site grant", () => {
    const definition: CustomTrackingDefinition = {
      id: "work-1", projectId: site, name: "Earthwork", description: "", status: "Active",
      dataType: "text", unit: "", showOnDashboard: false,
      createdAt: "2026-11-08T00:00:00.000Z", updatedAt: "2026-11-08T00:00:00.000Z",
      parameters: [
        { id: WORK_QUANTITY, name: "Quantity executed", dataType: "number", unit: "m³", required: true, showOnDashboard: false },
        { id: WORK_REMARKS, name: "Remarks", dataType: "text", unit: "", required: false, showOnDashboard: false },
        { id: WORK_REMOVED, name: "Removed", dataType: "yes_no", unit: "", required: false, showOnDashboard: false },
      ],
    };
    const entry: CustomTrackingEntry = {
      id: "entry-1", projectId: site, definitionId: definition.id, date: "2026-11-08",
      value: "", values: { [WORK_QUANTITY]: "3", [WORK_REMOVED]: "No" },
      definition: customMetricSnapshot(definition), createdAt: "2026-11-08T12:00:00.000Z",
      updatedAt: "2026-11-08T12:00:00.000Z",
    };
    const props = { items: [{ id: `custom:${definition.id}`, label: definition.name, href: "/work-1", definition }],
      entries: [entry], rateEvents: [{ id: "rate", projectId: site, definitionId: definition.id,
        unit: "m³", rate: 100, effectiveAt: "2026-11-08T10:00:00.000Z" }] };
    const quantityOnly = renderToStaticMarkup(createElement(WorkValueTable, {
      ...props, canViewValues: false, canEditRates: false, quantityHeading: "Quantity executed",
    }));
    expect(quantityOnly).toContain("Quantity executed");
    expect(quantityOnly).toContain("m³");
    expect(quantityOnly).not.toContain("Rate (₹/unit)");
    expect(quantityOnly).not.toContain("Value (₹)");
    expect(quantityOnly).not.toContain("Total value of work recorded");
    expect(quantityOnly).not.toContain("Set rate");
    const priced = renderToStaticMarkup(createElement(WorkValueTable, {
      ...props, canViewValues: true, canEditRates: false,
    }));
    expect(priced).toContain("Rate (₹/unit)");
    expect(priced).toContain("₹300");
    const pricedSheet = renderToStaticMarkup(createElement(WorkValueTable, {
      ...props, canViewValues: true, canEditRates: true, compactWorkSheet: true,
    }));
    expect((pricedSheet.match(/scope="col"/g) ?? [])).toHaveLength(6);
    expect(pricedSheet).toContain("₹100");
    expect(pricedSheet).toContain("₹300");
    expect(pricedSheet).toContain("Total value of work recorded");
    const quantityOnlySheet = renderToStaticMarkup(createElement(WorkValueTable, {
      ...props, canViewValues: false, canEditRates: false, compactWorkSheet: true,
    }));
    expect((quantityOnlySheet.match(/scope="col"/g) ?? [])).toHaveLength(4);
    expect(quantityOnlySheet).not.toContain("Rate (₹/unit)");
    expect(quantityOnlySheet).not.toContain("Total value of work recorded");

    const steel = { ...definition, id: "work-2", name: "Steel" };
    const unpriced = { ...definition, id: "work-3", name: "Unpriced item" };
    const secondEntry = { ...entry, id: "entry-2", definitionId: steel.id,
      definition: customMetricSnapshot(steel), values: { ...entry.values!, [WORK_QUANTITY]: "2" } };
    const thirdEntry = { ...entry, id: "entry-3", definitionId: unpriced.id,
      definition: customMetricSnapshot(unpriced), values: { ...entry.values!, [WORK_QUANTITY]: "1" } };
    const all = renderToStaticMarkup(createElement(WorkValueTable, {
      ...props,
      items: [props.items[0], { id: steel.id, label: steel.name, href: "/work-2", definition: steel },
        { id: unpriced.id, label: unpriced.name, href: "/work-3", definition: unpriced }],
      entries: [entry, secondEntry, thirdEntry],
      rateEvents: [...props.rateEvents, { id: "rate-2", projectId: site, definitionId: steel.id,
        unit: "m³", rate: 200, effectiveAt: "2026-11-08T10:00:00.000Z" }],
      canViewValues: true, canEditRates: true,
    }));
    expect(all).toContain("₹400");
    expect(all).toContain("₹700");
    expect(all).toContain("1 work item has no rate.");
    expect(all).toContain("Set rate");

    const zeroRate = { ...definition, id: "work-4", name: "Zero-rate item" };
    const zeroEntry = { ...entry, id: "entry-4", definitionId: zeroRate.id, definition: customMetricSnapshot(zeroRate) };
    const dashboardProps = {
      ...props,
      items: [props.items[0], { id: `custom:${steel.id}`, label: steel.name, href: "/work-2", definition: steel },
        { id: `custom:${unpriced.id}`, label: unpriced.name, href: "/work-3", definition: unpriced },
        { id: `custom:${zeroRate.id}`, label: zeroRate.name, href: "/work-4", definition: zeroRate }],
      entries: [entry, secondEntry, thirdEntry, zeroEntry, { ...entry, id: "other-site-entry", projectId: "other-site" }],
      rateEvents: [...props.rateEvents,
        { id: "rate-2", projectId: site, definitionId: steel.id, unit: "m³", rate: 200, effectiveAt: "2026-11-08T10:00:00.000Z" },
        { id: "rate-4", projectId: site, definitionId: zeroRate.id, unit: "m³", rate: 0, effectiveAt: "2026-11-08T10:00:00.000Z" }],
      dashboardSummary: true,
      canEditRates: false,
    };
    const dashboard = renderToStaticMarkup(createElement(WorkValueTable, { ...dashboardProps, canViewValues: true }));
    expect([...dashboard.matchAll(/scope="col">([^<]+)<\/th>/g)].map(match => match[1])).toEqual([
      "Sl. No.", "Work item", "Quantity executed", "Unit", "Rate (₹/unit)", "Value (₹)",
    ]);
    expect(dashboard).toContain('<td class="work-numeric">₹100</td><td class="work-numeric"><strong>₹300</strong></td>');
    expect(dashboard).toContain('<td class="work-numeric">₹0</td><td class="work-numeric"><strong>₹0</strong></td>');
    expect(dashboard).toContain('<td class="work-numeric">—</td><td class="work-numeric"><strong>—</strong></td>');
    expect(dashboard.match(/Total value of work recorded/g)).toHaveLength(1);
    expect(dashboard).toContain("₹700");
    expect(dashboard).toContain("Partial total");
    expect(dashboard).not.toContain("Set rate");
    expect(dashboard).not.toContain("with no entries");
    const otherPeriod = renderToStaticMarkup(createElement(WorkValueTable, { ...dashboardProps, from: "2026-11-09", to: "2026-11-09", canViewValues: true }));
    expect(otherPeriod).toContain("No work recorded for this period");
    expect(otherPeriod).toContain("Show 4 items with no entries");
    expect(otherPeriod).not.toContain("<table");
    expect(otherPeriod).not.toContain("₹700");
    expect(otherPeriod).not.toContain("Partial total");
    const employeeDashboard = renderToStaticMarkup(createElement(WorkValueTable, { ...dashboardProps, canViewValues: false }));
    expect((employeeDashboard.match(/scope="col"/g) ?? [])).toHaveLength(4);
    expect(employeeDashboard).not.toContain("Rate (₹/unit)");
    expect(employeeDashboard).not.toContain("Value (₹)");
    expect(employeeDashboard).not.toContain("Total value of work recorded");
    expect(employeeDashboard).not.toContain("Partial total");
    expect(employeeDashboard).not.toContain("Set rate");
  });

  it.each([true, false])("collapses only empty Dashboard items with rate access %s", canViewValues => {
    const db = createDemoSeed("data:image/png;base64,test");
    const work = db.customTrackingDefinitions.find(item => item.id === DEMO_EARTH_WORK_ID)!;
    const source = db.customTrackingEntries.find(entry => entry.definitionId === work.id)!;
    const items = [work, { ...work, id: "empty", name: "Paving" }, { ...work, id: "zero", name: "Backfill" }]
      .map(definition => ({ id: definition.id, definition, label: definition.name, href: `/work-log?item=${definition.id}` }));
    const props = {
      items, rateEvents: db.workItemRateEvents, canViewValues, canEditRates: false, from: source.date, to: source.date,
      entries: [source,
        { ...source, id: "removed", definitionId: "empty", values: { ...source.values, [WORK_REMOVED]: "Yes" } },
        { ...source, id: "elsewhere", definitionId: "empty", projectId: "other-site" },
        { ...source, id: "zero", definitionId: "zero", values: { ...source.values, [WORK_QUANTITY]: "0" } }],
    };
    const dashboard = renderToStaticMarkup(createElement(WorkValueTable, { ...props, dashboardSummary: true }));
    expect(dashboard).toContain("Earth Work");
    expect(dashboard).toContain("Backfill");
    expect(dashboard).toContain("<strong>0</strong>");
    expect(dashboard).not.toContain("Paving");
    expect(dashboard).toContain("Show 1 item with no entries");
    expect(dashboard).toContain('aria-expanded="false"');
    expect(dashboard.includes("₹")).toBe(canViewValues);
    const log = renderToStaticMarkup(createElement(WorkValueTable, props));
    expect(log).toContain("Paving");
    expect(log).not.toContain("with no entries");
  });
});
