import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "../src/app/api/feedback/route";
import { feedbackSchema } from "../src/lib/feedback";

const state = vi.hoisted(() => ({
  user: vi.fn(),
  memberships: vi.fn(),
  insert: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({
  auth: { getUser: state.user },
  from: (table: string) => table === "feedback_submissions"
    ? { insert: state.insert }
    : { select: () => ({ eq: () => ({ eq: () => ({ order: state.memberships }) }) }) },
}) }));

const actor = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const company = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const other = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const requestId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const body = { message: "Please add a clearer materials summary.", pagePath: "/inventory", companyId: company, requestId };
const origin = "https://staging.example.test";
const send = (payload: object = body, requestOrigin = origin) => POST(new NextRequest(`${origin}/api/feedback`, {
  method: "POST",
  headers: { origin: requestOrigin, host: "staging.example.test", "Content-Type": "application/json" },
  body: JSON.stringify(payload),
}));

beforeEach(() => {
  state.user.mockReset().mockResolvedValue({ data: { user: { id: actor, is_anonymous: false } }, error: null });
  state.memberships.mockReset().mockResolvedValue({ data: [{ organization_id: company }], error: null });
  state.insert.mockReset().mockResolvedValue({ error: null });
});

describe("feedback submission", () => {
  it("accepts only a bounded message and clean page path", () => {
    expect(feedbackSchema.safeParse(body).success).toBe(true);
    expect(feedbackSchema.safeParse({ ...body, pagePath: "/tracking-groups/Site%20Operations" }).success).toBe(true);
    expect(feedbackSchema.safeParse({ ...body, message: "short" }).success).toBe(false);
    expect(feedbackSchema.safeParse({ ...body, pagePath: "/inventory?token=secret" }).success).toBe(false);
    expect(feedbackSchema.safeParse({ ...body, password: "secret" }).success).toBe(false);
  });

  it("rejects cross origin and unauthenticated requests before storage", async () => {
    expect((await send(body, "https://foreign.example.test")).status).toBe(403);
    expect(state.insert).not.toHaveBeenCalled();
    state.user.mockResolvedValue({ data: { user: null }, error: null });
    expect((await send()).status).toBe(401);
    expect(state.insert).not.toHaveBeenCalled();
  });

  it("derives identity and checks company membership before saving", async () => {
    expect((await send({ ...body, companyId: other })).status).toBe(403);
    expect(state.insert).not.toHaveBeenCalled();
    const response = await send();
    expect(response.status).toBe(201);
    expect(state.insert).toHaveBeenCalledWith({
      request_id: requestId, profile_id: actor, organization_id: company,
      message: body.message, page_path: "/inventory",
    });
  });

  it("acknowledges a repeated request ID and reports storage or rate-limit failures", async () => {
    state.insert.mockResolvedValueOnce({ error: { code: "23505", message: "duplicate key" } });
    expect((await send()).status).toBe(200);
    state.insert.mockResolvedValueOnce({ error: { code: "P0001", message: "Feedback limit reached." } });
    expect((await send()).status).toBe(429);
    state.insert.mockResolvedValueOnce({ error: { code: "XX000", message: "database unavailable" } });
    expect((await send()).status).toBe(503);
  });
});
