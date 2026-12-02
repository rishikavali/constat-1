import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const authState = vi.hoisted(() => ({
  user: null as { id: string } | null,
  exchangeError: null as Error | null,
  verifyError: null as Error | null,
  setCookie: false,
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: (...args: unknown[]) => {
    const options = args[2] as {
      cookies: {
        setAll: (
          cookies: Array<{
            name: string;
            value: string;
            options: { path: string };
          }>,
          headers: Record<string, string>,
        ) => void;
      };
    };
    const setTestCookie = () => {
      if (authState.setCookie) {
        options.cookies.setAll(
          [{ name: "sb-test", value: "session", options: { path: "/" } }],
          {},
        );
      }
    };

    return {
      auth: {
        getUser: async () => {
          setTestCookie();
          return { data: { user: authState.user } };
        },
        exchangeCodeForSession: async () => {
          setTestCookie();
          return { error: authState.exchangeError };
        },
        verifyOtp: async () => {
          setTestCookie();
          return { error: authState.verifyError };
        },
      },
    };
  },
}));

import { GET as authCallback } from "../src/app/auth/callback/route";
import { updateSession } from "../src/lib/supabase/proxy";

describe("same-origin authentication redirects", () => {
  beforeEach(() => {
    authState.user = null;
    authState.exchangeError = null;
    authState.verifyError = null;
    authState.setCookie = false;
  });

  it("keeps localhost when the internal request URL uses the wildcard binding", async () => {
    const request = new NextRequest(
      "http://0.0.0.0:3000/auth/callback?error_code=expired",
      { headers: { host: "localhost:3000" } },
    );

    const response = await authCallback(request);
    const location = response.headers.get("location");

    expect(location).toBe(
      "http://localhost:3000/login?message=confirmation-failed",
    );
    expect(new URL(location!).origin).toBe(
      "http://localhost:3000",
    );
  });

  it("preserves an HTTPS public origin behind a production proxy", async () => {
    const request = new NextRequest("http://0.0.0.0:3000/machinery", {
      headers: {
        host: "app.constat.example",
        "x-forwarded-host": "app.constat.example",
        "x-forwarded-proto": "https",
      },
    });

    const response = await updateSession(request);
    const location = response.headers.get("location");

    expect(location).toBe(
      "https://app.constat.example/login?next=%2Fmachinery",
    );
  });

  it("ignores a forwarded host that does not match the public Host header", async () => {
    const request = new NextRequest("http://0.0.0.0:3000/diesel", {
      headers: {
        host: "localhost:3000",
        "x-forwarded-host": "external.example",
        "x-forwarded-proto": "http",
      },
    });

    const response = await updateSession(request);

    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/login?next=%2Fdiesel",
    );
  });

  it("rejects an unsafe forwarded protocol", async () => {
    const request = new NextRequest("http://0.0.0.0:3000/diesel", {
      headers: {
        host: "localhost:3000",
        "x-forwarded-proto": "javascript",
      },
    });

    const response = await updateSession(request);

    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/login?next=%2Fdiesel",
    );
  });

  it.each([
    "https://external.example/path",
    "//external.example/path",
    "/\\external.example/path",
  ])("rejects an unsafe callback destination: %s", async (next) => {
    const requestUrl = new URL("http://0.0.0.0:3000/auth/callback");
    requestUrl.searchParams.set("code", "test-code");
    requestUrl.searchParams.set("next", next);
    const request = new NextRequest(requestUrl, {
      headers: { host: "localhost:3000" },
    });

    const response = await authCallback(request);

    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/onboarding/company",
    );
  });

  it("preserves protected destinations and refreshed session cookies", async () => {
    authState.setCookie = true;
    const request = new NextRequest("http://0.0.0.0:3000/diesel", {
      headers: { host: "localhost:3000" },
    });

    const response = await updateSession(request);

    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/login?next=%2Fdiesel",
    );
    expect(response.cookies.get("sb-test")?.value).toBe("session");
  });

  it("sends authenticated login visits through authorized workspace selection", async () => {
    authState.user = { id: "user-id" };
    const request = new NextRequest("http://0.0.0.0:3000/login", {
      headers: { host: "localhost:3000" },
    });

    const response = await updateSession(request);

    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/workspace",
    );
  });

  it("rejects an existing cookie after Auth no longer has the user", async () => {
    authState.user = null;
    authState.setCookie = true;
    const protectedPage = await updateSession(new NextRequest("https://constat-staging-app.vercel.app/dashboard"));
    const loginPage = await updateSession(new NextRequest("https://constat-staging-app.vercel.app/login"));

    expect(protectedPage.headers.get("location")).toBe("https://constat-staging-app.vercel.app/login?next=%2Fdashboard");
    expect(loginPage.headers.get("location")).toBeNull();
  });
});

it("lets only the exact lifecycle worker path authenticate itself", async () => {
  authState.user = null;
  const worker = await updateSession(new NextRequest("https://constat-staging-app.vercel.app/api/sites/lifecycle-expiry"));
  expect(worker.headers.get("location")).toBeNull();
  const browser = await updateSession(new NextRequest("https://constat-staging-app.vercel.app/api/sites/example/renew"));
  expect(browser.headers.get("location")).toContain("/login?");
});
