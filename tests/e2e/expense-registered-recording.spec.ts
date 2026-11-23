import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { businessDay } from "../../src/lib/entry-edit-window";
import type { Database } from "../../src/lib/supabase/database.types";
import { createLocalOwnerFixture } from "./local-owner-fixture";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF9sAAAAASUVORK5CYII=", "base64");

test("registered expenses require an uploaded bill and can be edited without replacing it", async ({ page }) => {
  const { email, password, siteId, organizationId } = await createLocalOwnerFixture(page, "Expense recording QA");
  const client = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  expect((await client.auth.signInWithPassword({ email, password })).error).toBeNull();
  const missingBill = await client.from("account_entries").insert({
    organization_id: organizationId, project_id: siteId, record_date: businessDay(),
    entry_type: "expense", description: "Missing bill fixture", amount: 30,
  });
  expect(missingBill.error).toMatchObject({ code: "23514", message: "Upload a bill photo before recording an expense." });

  await page.goto("/accounts");
  await page.getByRole("button", { name: "Record expense" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Record expense" });
  await dialog.getByLabel("Amount (₹)").fill("1200");
  await dialog.getByLabel("Description").fill("Site supplies");
  const save = dialog.getByRole("button", { name: "Save expense" });
  await expect(save).toBeDisabled();
  const upload = "**/storage/v1/object/constat-private-media/**";
  await page.route(upload, route => route.fulfill({ status: 503, json: { message: "Temporary upload error" } }), { times: 1 });
  const billInput = dialog.getByLabel("Bill photo", { exact: true });
  const file = { name: "bill.png", mimeType: "image/png", buffer: png };
  await billInput.setInputFiles(file);
  await expect(dialog.getByRole("alert")).toContainText("retry");
  await expect(dialog.getByLabel("Amount (₹)")).toHaveValue("1200");
  await expect(dialog.getByLabel("Description")).toHaveValue("Site supplies");
  await expect(save).toBeDisabled();
  await billInput.setInputFiles(file);
  await expect(save).toBeEnabled();
  await save.click();
  await expect(dialog).toBeHidden();
  await page.reload();
  const row = page.locator(".daily-expenses-table tbody tr").filter({ hasText: "Site supplies" });
  await row.getByRole("button", { name: "Open bill" }).click();
  const image = page.getByRole("dialog", { name: "Expense bill" }).getByAltText("Expense bill");
  await expect.poll(() => image.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  const viewer = page.getByRole("dialog", { name: "Expense bill" });
  await viewer.getByRole("button", { name: "Zoom in" }).click();
  await expect(viewer.locator(".record-attachment-image")).toHaveClass(/is-zoomed/);
  await viewer.getByRole("button", { name: "Close", exact: true }).last().click();

  const saved = await client.from("account_entries").select("id,entry_number,photo,category_id,payment_mode,party").eq("project_id", siteId).single();
  expect(saved.error).toBeNull();
  expect(saved.data).toMatchObject({ entry_number: "SITE-0001", category_id: null, payment_mode: null, party: null });
  expect(saved.data?.photo).toContain(`${siteId}/accounts/${saved.data!.id}/`);
  await page.setViewportSize({ width: 390, height: 844 });
  await row.getByRole("button", { name: "View expense SITE-0001" }).click();
  await page.getByRole("dialog", { name: /^Expense ·/ }).getByRole("button", { name: "Edit record" }).click();
  const edit = page.getByRole("dialog", { name: "Edit expense" });
  await edit.getByLabel("Amount (₹)").fill("1300");
  await expect(edit.getByText("Bill photo ready")).toBeVisible();
  await edit.getByRole("button", { name: "Save expense" }).click();
  await expect(page.locator(".daily-expenses-table tfoot")).toContainText("₹1,300");
  const updated = await client.from("account_entries").select("id,entry_number,photo,amount").eq("project_id", siteId).single();
  expect(updated.data).toMatchObject({ id: saved.data!.id, entry_number: "SITE-0001", amount: 1300, photo: saved.data!.photo });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
