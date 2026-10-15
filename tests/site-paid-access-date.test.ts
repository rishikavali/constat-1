import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  user: vi.fn(),
  access: vi.fn(),
  mode: vi.fn(),
  userFrom: vi.fn(),
  backendFrom: vi.fn(),
  backend: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: m.user },
    from: m.userFrom,
    rpc: (name: string, args?: unknown) =>
      name === "billing_runtime_mode" ? m.mode(name) : m.access(name, args),
  }),
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: m.backend }));
import { siteDashboardDateBoundary } from "../src/lib/site-paid-access-date";
import { GET } from "../src/app/api/sites/[projectId]/date-boundary/route";

const siteA = "81000000-0000-0000-0000-000000000001",
  siteB = "81000000-0000-0000-0000-000000000002";
type Row = Record<string, string | boolean>;
let projectRows: Row[], tables: Record<string, Row[]>;
// Fixture query adapter: exercises site/company filters and ordering against mixed histories.
function query(rows: Row[], error: null | { code: string } = null) {
  let result = [...rows];
  const q = {
    select: () => q,
    eq: (key: string, value: unknown) => {
      result = result.filter((r) => r[key] === value);
      return q;
    },
    in: (key: string, values: string[]) => {
      result = result.filter((r) => values.includes(String(r[key])));
      return q;
    },
    lte: (key: string, value: string) => {
      result = result.filter((r) => String(r[key]) <= value);
      return q;
    },
    order: (key: string, { ascending }: { ascending: boolean }) => {
      result.sort(
        (a, b) =>
          String(a[key]).localeCompare(String(b[key])) * (ascending ? 1 : -1),
      );
      return q;
    },
    limit: (n: number) => {
      result = result.slice(0, n);
      return q;
    },
    maybeSingle: async () => ({ data: result[0] ?? null, error }),
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve({ data: result, error }).then(resolve),
  };
  return q;
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-13T10:00:00Z"));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://fixture.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fixture-server-key");
  m.user.mockResolvedValue({
    data: { user: { id: "approved-member" } },
    error: null,
  });
  m.access.mockResolvedValue({ data: "covered", error: null });
  m.mode.mockResolvedValue({ data: "test", error: null });
  projectRows = [
    {
      id: siteA,
      organization_id: "company-a",
      requires_payment: true,
      start_date: "2026-09-01",
    },
    {
      id: siteB,
      organization_id: "company-a",
      requires_payment: true,
      start_date: "2026-09-01",
    },
  ];
  tables = {
    razorpay_test_subscription_sites: [
      { project_id: siteA, organization_id: "company-a", link_id: "old-link" },
      {
        project_id: siteA,
        organization_id: "company-a",
        link_id: "replacement-link",
      },
      {
        project_id: siteB,
        organization_id: "company-a",
        link_id: "other-site-link",
      },
      {
        project_id: siteA,
        organization_id: "other-company",
        link_id: "foreign-link",
      },
    ],
    razorpay_test_entitlement_periods: [
      {
        organization_id: "company-a",
        link_id: "replacement-link",
        period_start: "2026-10-12T18:45:26Z",
      },
      {
        organization_id: "company-a",
        link_id: "old-link",
        period_start: "2026-09-10T18:45:26Z",
      },
      {
        organization_id: "company-a",
        link_id: "old-link",
        period_start: "2026-10-10T18:45:26Z",
      },
      {
        organization_id: "company-a",
        link_id: "other-site-link",
        period_start: "2026-08-01T18:00:00Z",
      },
      {
        organization_id: "other-company",
        link_id: "foreign-link",
        period_start: "2025-01-01T00:00:00Z",
      },
    ],
  };
  m.userFrom.mockImplementation(() => query(projectRows));
  m.backendFrom.mockImplementation((table) => query(tables[table] ?? []));
  m.backend.mockReturnValue({ from: m.backendFrom, rpc: m.mode });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("read-only first paid site date", () => {
  it("reads the earliest verified period across replacements and renewals for this site only", async () => {
    expect(await siteDashboardDateBoundary(siteA)).toEqual({
      minimumDate: "2026-09-11",
      basis: "first_verified_paid_period",
    });
    expect(await siteDashboardDateBoundary(siteB)).toEqual({
      minimumDate: "2026-08-01",
      basis: "first_verified_paid_period",
    });
  });
  it("overlaps session-scoped reads while withholding the privileged client until authorization passes", async () => {
    let authorize!: (value: unknown) => void;
    m.user.mockReturnValue(
      new Promise((resolve) => {
        authorize = resolve;
      }),
    );
    const pending = siteDashboardDateBoundary(siteA);
    await Promise.resolve();
    expect(m.userFrom).toHaveBeenCalledWith("projects");
    expect(m.access).toHaveBeenCalledWith("project_billing_access_status", {
      target_project_id: siteA,
    });
    expect(m.mode).toHaveBeenCalledWith("billing_runtime_mode");
    expect(m.backend).not.toHaveBeenCalled();
    authorize({ data: { user: { id: "approved-member" } }, error: null });
    expect(await pending).toEqual({
      minimumDate: "2026-09-11",
      basis: "first_verified_paid_period",
    });
  });
  it("selects only the database's active payment mode", async () => {
    m.mode.mockResolvedValue({ data: "live", error: null });
    tables.razorpay_live_subscription_sites = [
      { project_id: siteA, organization_id: "company-a", link_id: "live-link" },
    ];
    tables.razorpay_live_entitlement_periods = [
      {
        organization_id: "company-a",
        link_id: "live-link",
        period_start: "2026-10-11T18:30:00Z",
      },
    ];
    expect(await siteDashboardDateBoundary(siteA)).toEqual({
      minimumDate: "2026-10-12",
      basis: "first_verified_paid_period",
    });
    expect(m.backendFrom).not.toHaveBeenCalledWith(
      "razorpay_test_entitlement_periods",
    );
  });
  it("does not substitute signup, reservation, or future unstarted access for verified paid history", async () => {
    tables.razorpay_test_entitlement_periods = [
      {
        organization_id: "company-a",
        link_id: "old-link",
        period_start: "2026-11-01T00:00:00Z",
      },
    ];
    await expect(siteDashboardDateBoundary(siteA)).rejects.toMatchObject({
      status: 503,
    });
  });
  it("returns an explicit bounded legacy site date rather than a null the client rejects", async () => {
    projectRows[0].requires_payment = false;
    m.access.mockResolvedValue({ data: "legacy", error: null });
    tables.razorpay_test_entitlement_periods = [];
    projectRows[0].start_date = "2026-09-24";
    const response = await GET(new Request("https://staging.example.test"), {
      params: Promise.resolve({ projectId: siteA }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      projectId: siteA,
      minimumDate: "2026-09-24",
      basis: "legacy_site_start",
    });
  });
  it("uses verified paid history even when a legacy flag remains on the site", async () => {
    projectRows[0].requires_payment = false;
    m.access.mockResolvedValue({ data: "legacy", error: null });
    expect(await siteDashboardDateBoundary(siteA)).toEqual({
      minimumDate: "2026-09-11",
      basis: "first_verified_paid_period",
    });
  });
  it("never substitutes the site start date for missing paid evidence or a failed lookup", async () => {
    tables.razorpay_test_entitlement_periods = [];
    await expect(siteDashboardDateBoundary(siteA)).rejects.toMatchObject({
      status: 503,
    });
    projectRows[0].requires_payment = false;
    // A covered site is not explicitly authorized for the legacy boundary.
    await expect(siteDashboardDateBoundary(siteA)).rejects.toMatchObject({
      status: 503,
    });
    m.access.mockResolvedValue({ data: "legacy", error: null });
    m.backendFrom.mockImplementation(() => query([], { code: "unavailable" }));
    await expect(siteDashboardDateBoundary(siteA)).rejects.toMatchObject({
      status: 503,
    });
  });
  it("fails closed for missing, invalid or future legacy site dates", async () => {
    projectRows[0].requires_payment = false;
    m.access.mockResolvedValue({ data: "legacy", error: null });
    tables.razorpay_test_entitlement_periods = [];
    for (const start of ["", "2026-02-30", "2027-04-01"]) {
      projectRows[0].start_date = start;
      await expect(siteDashboardDateBoundary(siteA)).rejects.toMatchObject({
        status: 503,
      });
    }
  });
  it("does not expose billing evidence to an unauthenticated or unassigned user", async () => {
    m.user.mockResolvedValue({ data: { user: null }, error: null });
    await expect(siteDashboardDateBoundary(siteA)).rejects.toMatchObject({
      status: 401,
    });
    expect(m.backend).not.toHaveBeenCalled();
    m.user.mockResolvedValue({
      data: { user: { id: "other-user" } },
      error: null,
    });
    projectRows = [];
    await expect(siteDashboardDateBoundary(siteA)).rejects.toMatchObject({
      status: 403,
    });
    expect(m.backend).not.toHaveBeenCalled();
  });
  it("keeps the existing paid access gate and reports lookup failures instead of lifting the limit", async () => {
    m.access.mockResolvedValue({ data: "expired", error: null });
    await expect(siteDashboardDateBoundary(siteA)).rejects.toMatchObject({
      status: 403,
    });
    expect(m.backend).not.toHaveBeenCalled();
    m.access.mockResolvedValue({ data: "covered", error: null });
    m.backendFrom.mockImplementation(() => query([], { code: "unavailable" }));
    await expect(siteDashboardDateBoundary(siteA)).rejects.toMatchObject({
      status: 503,
    });
  });
  it("returns only a date and site ID, with no caching or payment identifiers", async () => {
    const response = await GET(new Request("https://staging.example.test"), {
      params: Promise.resolve({ projectId: siteA }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      projectId: siteA,
      minimumDate: "2026-09-11",
      basis: "first_verified_paid_period",
    });
    expect(m.mode).toHaveBeenCalledWith("billing_runtime_mode");
  });
  it("rejects malformed site IDs before querying", async () => {
    const response = await GET(new Request("https://staging.example.test"), {
      params: Promise.resolve({ projectId: "project-demo" }),
    });
    expect(response.status).toBe(400);
    expect(m.user).not.toHaveBeenCalled();
  });
});

it("retains the site's historical date range after confirmed completion and expiry", async () => {
  m.access.mockResolvedValue({ data: "completed", error: null });
  const result = await siteDashboardDateBoundary(siteA);
  expect(result).toBeDefined();
  expect(m.backend).toHaveBeenCalled();
});

it("retains historical date limits when a reopened site expires without being completed again", async () => {
  m.access.mockResolvedValue({ data: "history", error: null });
  expect(await siteDashboardDateBoundary(siteA)).toEqual({
    minimumDate: "2026-09-11",
    basis: "first_verified_paid_period",
  });
});
