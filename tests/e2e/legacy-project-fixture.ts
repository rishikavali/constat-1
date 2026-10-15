import { createClient } from "@supabase/supabase-js";
import { expect, type Page } from "@playwright/test";

/** Existing-operation regressions use explicit grandfathered free fixtures.
 * New Add Site/payment behavior is tested separately in site-billing.spec.ts.
 * This helper cannot target a hosted app/API and never changes payment mode
 * on a pending site or grants a fabricated entitlement. */
export async function createLegacyLocalProject(page: Page, name: string, site = name) {
  const api = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
  const app = new URL(page.url());
  if ([api, app].some(url => url.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(url.hostname)) ||
    !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Disposable local fixture target required.");
  await page.goto("/my-sites");
  await expect(page.getByLabel("Current company")).toBeVisible();
  const company = await page.getByLabel("Current company").inputValue();
  const db = createClient(api.origin, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: membership, error: membershipError } = await db.from("organization_memberships").select("profile_id")
    .eq("organization_id", company).eq("role", "super_admin").eq("status", "approved").single();
  if (membershipError || !membership) throw new Error("Unique local fixture owner required.");
  const { data, error } = await db.from("projects").insert({ organization_id: company, name, site_name: site,
    location: "Pune", start_date: "2026-01-01", requires_payment: false,
    created_by: membership.profile_id }).select("id").single();
  if (error || !data) throw new Error("Local legacy fixture creation failed.");
  await page.reload();
  await expect(page.getByLabel("Current project").locator(`option[value="${data.id}"]`)).toHaveCount(1);
  await page.getByLabel("Current project").selectOption(data.id);
  return data.id as string;
}
