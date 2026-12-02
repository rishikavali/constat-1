import { randomUUID } from "node:crypto";
import { expect, test, type Page, type Route } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../src/lib/supabase/database.types";

const apiUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

function requireDisposableLocalTarget(baseURL: string | undefined) {
  const api = new URL(apiUrl);
  const app = new URL(baseURL ?? "");
  const localAppPort = api.port === "55321" ? "3013" : api.port === "54321" ? "3000" : "";
  if (
    api.protocol !== "http:" ||
    !["localhost", "127.0.0.1"].includes(api.hostname) ||
    !localAppPort ||
    app.protocol !== "http:" ||
    !["localhost", "127.0.0.1"].includes(app.hostname) ||
    app.port !== localAppPort ||
    !serviceKey
  )
    throw new Error("Session-race tests require the disposable local stack.");
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

async function createOwner(label: string) {
  const admin = createClient<Database>(apiUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const suffix = randomUUID();
  const email = `session-${suffix}@example.test`;
  const password = `Local-${suffix}-Test1!`;
  const organizationName = `${label} ${suffix}`;
  const organization = await admin
    .from("organizations")
    .insert({ name: organizationName })
    .select("id")
    .single();
  expect(organization.error).toBeNull();
  const organizationId = organization.data!.id;
  expect((await admin.from("employee_invitations").insert({
    organization_id: organizationId,
    invitee_email: email,
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  })).error).toBeNull();
  const user = await admin.auth.admin.createUser({
    email,
    password,
    user_metadata: {
      full_name: label,
      username: `session_${suffix.replaceAll("-", "").slice(0, 24)}`,
    },
  });
  expect(user.error).toBeNull();
  const userId = user.data.user!.id;
  expect((await admin.auth.admin.updateUserById(userId, { email_confirm: true })).error).toBeNull();
  expect(
    (
      await admin.from("organization_memberships").insert({
        organization_id: organizationId,
        profile_id: userId,
        role: "super_admin",
        status: "approved",
        approved_at: new Date().toISOString(),
      })
    ).error,
  ).toBeNull();
  expect(
    (
      await admin.from("projects").insert({
        organization_id: organizationId,
        name: `${label} site`,
        site_name: `${label} site`,
        location: "Local test",
        start_date: new Date().toISOString().slice(0, 10),
        requires_payment: false,
      })
    ).error,
  ).toBeNull();
  return { email, password, userId, organizationId, organizationName };
}

async function signIn(page: Page, account: Awaited<ReturnType<typeof createOwner>>) {
  await page.goto("/login");
  await page.getByLabel("Email Address").fill(account.email);
  await page.locator('input[name="password"]').fill(account.password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page.getByRole("banner")).toContainText(account.organizationName);
  await expect(page.getByRole("combobox", { name: "Current project" })).toHaveValue(/.+/);
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Open account menu" }).click();
  await page.getByRole("button", { name: "Logout", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
}

async function holdProfileRead(page: Page, userId: string) {
  const captured = deferred<void>();
  const release = deferred<void>();
  await page.route("**/rest/v1/profiles*", async (route: Route) => {
    if (new URL(route.request().url()).searchParams.get("id") !== `eq.${userId}`) {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    captured.resolve();
    await release.promise;
    await route.fulfill({ response }).catch(() => undefined);
  });
  return { captured: captured.promise, release: release.resolve };
}

test("a loaded account's delayed retry cannot restore it after sign-out", async ({
  page,
  baseURL,
}) => {
  requireDisposableLocalTarget(baseURL);
  const account = await createOwner("Signout race");
  await signIn(page, account);
  let failOnce = true;
  await page.route("**/rest/v1/profiles*", async (route) => {
    if (
      failOnce &&
      new URL(route.request().url()).searchParams.get("id") ===
        `eq.${account.userId}`
    ) {
      failOnce = false;
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ code: "LOCAL_TEST", message: "Read failed" }),
      });
      return;
    }
    await route.continue();
  });
  await page.reload();
  await expect(page.locator('main p[role="alert"]')).toContainText("workspace could not be loaded");
  await page.unroute("**/rest/v1/profiles*");

  const held = await holdProfileRead(page, account.userId);
  await page.getByRole("button", { name: "Try again" }).click();
  await held.captured;
  const otherTab = await page.context().newPage();
  await otherTab.goto("/dashboard");
  await expect(otherTab.getByRole("banner")).toContainText(account.organizationName);
  await signOut(otherTab);
  held.release();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("banner")).toHaveCount(0);
});

test("an old account's delayed read cannot replace a new account", async ({
  page,
  baseURL,
}) => {
  requireDisposableLocalTarget(baseURL);
  const first = await createOwner("First account");
  const second = await createOwner("Second account");
  await signIn(page, first);
  const otherTab = await page.context().newPage();
  await otherTab.goto("/dashboard");
  await expect(otherTab.getByRole("banner")).toContainText(first.organizationName);

  const held = await holdProfileRead(page, first.userId);
  await page.reload();
  await held.captured;
  await signOut(otherTab);
  await expect(page).toHaveURL(/\/login$/);
  await signIn(otherTab, second);
  held.release();
  await expect(page.getByRole("banner")).toHaveCount(0);
  await page.goto("/dashboard");
  await expect(page.getByRole("banner")).toContainText(second.organizationName);
  await expect(page.getByRole("banner")).not.toContainText(first.organizationName);
});

test("the latest failed retry survives an older successful response and remains retryable", async ({
  page,
  baseURL,
}) => {
  requireDisposableLocalTarget(baseURL);
  const account = await createOwner("Retry race");
  await signIn(page, account);
  let reads = 0;
  const firstCaptured = deferred<void>();
  const releaseFirst = deferred<void>();
  await page.route("**/rest/v1/profiles*", async (route) => {
    if (new URL(route.request().url()).searchParams.get("id") !== `eq.${account.userId}`) {
      await route.continue();
      return;
    }
    reads += 1;
    if (reads === 1 || reads === 3) {
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ code: "LOCAL_TEST", message: "Read failed" }),
      });
      return;
    }
    if (reads === 2) {
      const response = await route.fetch();
      firstCaptured.resolve();
      await releaseFirst.promise;
      await route.fulfill({ response }).catch(() => undefined);
      return;
    }
    await route.continue();
  });

  await page.reload();
  await expect(page.locator('main p[role="alert"]')).toContainText("workspace could not be loaded");
  await page.getByRole("button", { name: "Try again" }).click();
  await firstCaptured.promise;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => reads).toBe(3);
  await expect(page.locator('main p[role="alert"]')).toContainText("workspace could not be loaded");
  releaseFirst.resolve();
  await expect(page.locator('main p[role="alert"]')).toContainText("workspace could not be loaded");
  await page.unroute("**/rest/v1/profiles*");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("banner")).toContainText(account.organizationName);
});

test("a current session-verification failure blocks access until a successful retry", async ({
  page,
  baseURL,
}) => {
  requireDisposableLocalTarget(baseURL);
  const account = await createOwner("Verification retry");
  await signIn(page, account);
  let verificationReads = 0;
  await page.route("**/auth/v1/user*", async (route) => {
    verificationReads += 1;
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ code: "LOCAL_TEST", msg: "Temporary auth failure" }),
    });
  });

  await page.reload();
  await expect.poll(() => verificationReads).toBeGreaterThan(0);
  await expect(page.locator('main p[role="alert"]')).toContainText(
    "session could not be verified",
  );
  await expect(page.getByRole("banner")).toHaveCount(0);
  await page.unroute("**/auth/v1/user*");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("banner")).toContainText(account.organizationName);
});

test("sign-out cancels the initial workspace read before it resolves", async ({
  page,
  baseURL,
}) => {
  requireDisposableLocalTarget(baseURL);
  const account = await createOwner("Initial race");
  await signIn(page, account);
  const otherTab = await page.context().newPage();
  await otherTab.goto("/dashboard");
  await expect(otherTab.getByRole("banner")).toContainText(account.organizationName);

  const held = await holdProfileRead(page, account.userId);
  await page.reload();
  await held.captured;
  await expect(page.getByText("Opening ConStat…")).toBeVisible();
  await signOut(otherTab);
  held.release();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("banner")).toHaveCount(0);
});
