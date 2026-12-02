import { createClient } from "@supabase/supabase-js";
import { expect, type Page } from "@playwright/test";
import { seedLocalLegacyStartDate } from "./local-owner-fixture";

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
  const selector = page.getByRole("combobox", { name: "Current project" }).first();
  await expect(selector).toBeVisible();
  const selectedProjectId = await selector.inputValue();
  const db = createClient(api.origin, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: selected, error: selectedError } = await db.from("projects")
    .select("organization_id,created_by").eq("id", selectedProjectId).single();
  if (selectedError || !selected?.organization_id || !selected.created_by) throw new Error("Selected local fixture site required.");
  const { data, error } = await db.from("projects").insert({ organization_id: selected.organization_id, name, site_name: site,
    location: "Pune", start_date: "2026-01-01", requires_payment: false,
    created_by: selected.created_by }).select("id").single();
  if (error || !data) throw new Error("Local legacy fixture creation failed.");
  seedLocalLegacyStartDate(data.id);
  await page.reload();
  await expect(selector.locator(`option[value="${data.id}"]`)).toHaveCount(1);
  await selector.selectOption(data.id);
  return data.id as string;
}
