import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkout, confirmedUser } from "./fixtures/registration";
import Page from "@/app/signup/paid/page";

const m = vi.hoisted(() => ({ session: vi.fn(), inspect: vi.fn(), step: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({}) }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(path); } }));
vi.mock("@/components/auth-pages", () => ({ AuthPage: () => null }));
vi.mock("@/lib/registration-http", () => ({ registrationSession: m.session }));

const session = { checkout, ownsEmail: true, user: null, store: { inspect: m.inspect, step: m.step } };
describe("paid signup destination", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    m.session.mockResolvedValue(session);
    m.inspect.mockResolvedValue({ state: "paid" });
  });
  it("keeps a paid checkout private until the inbox is verified", async () => {
    m.session.mockResolvedValue({ ...session, ownsEmail: false });
    await expect(Page()).rejects.toThrow("/subscribe");
    expect(m.inspect).not.toHaveBeenCalled();
  });
  it.each(["setup", "confirm"])("shows only the %s step", async step => {
    m.step.mockResolvedValue(step);
    expect((await Page()).props).toMatchObject({
      paidEmail: checkout.email, awaitingConfirmation: step === "confirm",
    });
  });
  it.each(["paid", "claimed"])("requires a confirmed sign-in to finish a %s checkout", async state => {
    m.inspect.mockResolvedValue({ state });
    m.step.mockResolvedValue("login");
    await expect(Page()).rejects.toThrow("/login?next=/subscribe/complete");
    m.session.mockResolvedValue({ ...session, user: confirmedUser });
    await expect(Page()).rejects.toThrow("/subscribe/complete");
    m.session.mockResolvedValue({ ...session, user: { ...confirmedUser, id: "unrelated" } });
    await expect(Page()).rejects.toThrow("/subscribe");
  });
  it.each(["recover", "review"])("keeps account creation hidden for %s", async step => {
    m.step.mockResolvedValue(step);
    await expect(Page()).rejects.toThrow("/subscribe");
  });
  it.each(["review", "expired", "pending"])("doesn't use stale evidence when payment is %s", async state => {
    m.inspect.mockResolvedValue({ state });
    await expect(Page()).rejects.toThrow("/subscribe");
    expect(m.step).not.toHaveBeenCalled();
  });
});
