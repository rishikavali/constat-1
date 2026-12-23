import { NextRequest } from "next/server";
import { expect, it } from "vitest";
import { canonicalRedirect } from "../src/lib/canonical-host";

function visit(path: string, cookie = "", host = "constat.in", method = "GET", accept = "text/html") {
  return canonicalRedirect(new NextRequest("https://" + host + path, {
    method, headers: { host, accept, cookie },
  }));
}

it.each(["www.constat.in", "constat-staging.yadavrishik22.workers.dev",
  "925f8825-constat-production.yadavrishik22.workers.dev", "localhost:3000"])(
  "leaves %s untouched", async host => {
    expect(await visit("/login", "", host)).toBeNull();
  });

it("redirects once to an exact HTTPS www URL, preserving encoded and repeated query values", async () => {
  const path = "/login?next=%2Fdashboard&a=1&a=2&word=a+b";
  const response = await visit(path);
  expect(response?.status).toBe(307);
  expect(response?.headers.get("location")).toBe("https://www.constat.in" + path);
  expect(response?.headers.get("cache-control")).toContain("no-store");
  const marker = response?.headers.get("set-cookie");
  expect(marker).toContain("Max-Age=5; Secure; HttpOnly; SameSite=Lax");
  expect(marker).not.toContain("dashboard");
  expect((await visit("/", marker?.split(";")[0]))?.status).toBe(307);
});

it("recovers once from a cached www 308 and bounds any further retries", async () => {
  const path = "/login?code=never-in-html";
  const first = await visit(path);
  const second = await visit(path, first?.headers.get("set-cookie")?.split(";")[0]);
  expect(second?.status).toBe(200);
  const html = await second?.text();
  expect(html).toContain('cache: "reload"');
  expect(html).toContain('credentials: "omit"');
  expect(html).not.toContain("never-in-html");
  const third = await visit(path, second?.headers.get("set-cookie")?.split(";")[0]);
  expect(await third?.text()).not.toContain("<script>");
});

it.each([["/api/items", "GET", "text/html"], ["/auth/callback?code=a", "GET", "text/html"],
  ["/login", "POST", "text/html"], ["/login", "GET", "*/*"]])(
  "never replays %s %s %s", async (path, method, accept) => {
    const res = await visit(path, "", "constat.in", method, accept);
    expect(res?.status).toBe(307);
    expect(res?.headers.has("set-cookie")).toBe(false);
  });
