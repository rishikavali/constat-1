import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import Page from "@/app/subscribe/page";
import { registrationConfiguration } from "@/lib/registration-backend";

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/components/subscription-registration", () => ({
  SubscriptionRegistration: () => "First-site checkout",
}));

function useBindings(file: string) {
  const config = JSON.parse(readFileSync(file, "utf8"));
  for (const [name, value] of Object.entries<string>(config.vars))
    vi.stubEnv(name, value);
}

afterEach(() => vi.unstubAllEnvs());

it("opens first-site checkout with the staging Worker switches and Test Mode credentials", async () => {
  useBindings("wrangler.jsonc");
  vi.stubEnv("RAZORPAY_TEST_KEY_ID", "rzp_test_fixture");
  vi.stubEnv("RAZORPAY_TEST_KEY_SECRET", "test-only");
  vi.stubEnv("RAZORPAY_TEST_SITE_PLAN_ID", "plan_fixture");
  expect(registrationConfiguration().mode).toBe("test");
  expect(renderToStaticMarkup(await Page())).toContain("First-site checkout");
});

it("keeps production paused with a login link and rejects even a copied test configuration", async () => {
  useBindings("wrangler.production.jsonc");
  expect(() => registrationConfiguration()).toThrow();
  const html = renderToStaticMarkup(await Page());
  expect(html).toContain("New subscriptions are paused");
  expect(html).toContain('href="/login"');
  expect(html).not.toContain("First-site checkout");
  expect(html).not.toMatch(/<form|<button/);

  useBindings("wrangler.jsonc");
  vi.stubEnv("CONSTAT_DEPLOYMENT_ENV", "production");
  vi.stubEnv("RAZORPAY_TEST_KEY_ID", "rzp_test_fixture");
  vi.stubEnv("RAZORPAY_TEST_KEY_SECRET", "test-only");
  vi.stubEnv("RAZORPAY_TEST_SITE_PLAN_ID", "plan_fixture");
  expect(() => registrationConfiguration()).toThrow();
});
