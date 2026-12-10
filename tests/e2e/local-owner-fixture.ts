import { createClient } from "@supabase/supabase-js";
import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";

function localDatabaseContainer(api: URL) {
  if (api.port === "55321") return "supabase_db_constat-access-qa";
  if (api.port === "54321") return "supabase_db_constat-1";
  throw new Error("Use a designated local ConStat database.");
}

/** Simulate an existing free site created before paid-start enforcement.
 * The current schema intentionally clears start_date on every new insert. */
export function seedLocalLegacyStartDate(siteId: string, startDate = "2026-01-01") {
  const api = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
  if (api.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(api.hostname) ||
    !/^[0-9a-f-]{36}$/i.test(siteId) || !/^\d{4}-\d{2}-\d{2}$/.test(startDate))
    throw new Error("Disposable local legacy site and calendar date required.");
  const sql = `begin; set local session_replication_role = replica; update public.projects set start_date = '${startDate}' where id = '${siteId}' and requires_payment = false returning start_date; commit;`;
  const output = execFileSync("docker", ["exec", localDatabaseContainer(api), "psql", "-U", "postgres", "-d", "postgres", "-Atc", sql], { encoding: "utf8" });
  if (!output.includes("UPDATE 1")) throw new Error("The local legacy site was not updated.");
}

/** A disposable registered owner and grandfathered free site for browser tests.
 * The public owner signup requires a paid subscription and is tested separately. */
export async function createLocalOwnerFixture(page: Page, label: string, credentials?: { email: string; password: string }, legacyMaterials = true) {
  const api = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
  const app = new URL(process.env.PLAYWRIGHT_TEST_BASE_URL ?? "http://localhost:3000");
  if (api.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(api.hostname) ||
    app.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(app.hostname) ||
    app.port !== (api.port === "55321" ? "3013" : "3000") ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Disposable local app and Supabase required.");
  localDatabaseContainer(api);
  const admin = createClient(api.origin, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const suffix = crypto.randomUUID();
  const email = credentials?.email ?? `qa-${suffix}@example.test`;
  const password = credentials?.password ?? `Local-${suffix}-Test1!`;
  const organization = await admin.from("organizations").insert({ name: `${label} ${suffix}` }).select("id").single();
  expect(organization.error).toBeNull();
  const organizationId = organization.data!.id;
  expect((await admin.from("employee_invitations").insert({
    organization_id: organizationId, invitee_email: email,
    expires_at: new Date(Date.now() + 86400000).toISOString(),
  })).error).toBeNull();
  const owner = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { full_name: label, username: `qa_${suffix.replaceAll("-", "")}`.slice(0, 40) },
  });
  expect(owner.error).toBeNull();
  const ownerId = owner.data.user!.id;
  expect((await admin.from("organization_memberships").insert({
    organization_id: organizationId, profile_id: ownerId, role: "super_admin", status: "approved",
    approved_at: new Date().toISOString(),
  })).error).toBeNull();
  const site = await admin.from("projects").insert({
    organization_id: organizationId, name: `${label} sample site`, site_name: `${label} sample site`,
    location: "Disposable local", requires_payment: false, created_by: ownerId,
    ...(legacyMaterials ? { legacy_material_defaults: true } : {}),
  }).select("id").single();
  expect(site.error).toBeNull();
  seedLocalLegacyStartDate(site.data!.id);
  await page.goto("/login");
  await page.getByRole("textbox", { name: /Email Address/ }).fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await expect(page).toHaveURL(/\/(?:dashboard|on-site)(?:\?|$)/);
  return { admin, email, password, organizationId, ownerId, siteId: site.data!.id };
}
