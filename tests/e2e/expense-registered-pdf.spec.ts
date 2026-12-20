import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { displayDate } from "../../src/lib/format";
import type { Database } from "../../src/lib/supabase/database.types";
import { PRIVATE_MEDIA_BUCKET } from "../../src/lib/supabase/media";
import { createConfirmedLocalUser, createLocalOwnerFixture } from "./local-owner-fixture";

function testBill() {
  const content = "BT /F1 16 Tf 36 150 Td (ConStat QA expense bill) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let document = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = document.length;
    document += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = document.length;
  document += `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) document += `${String(offset).padStart(10, "0")} 00000 n \n`;
  document += `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(document, "ascii");
}

test("registered PDF bills persist, preview inline, retry and require the site's expense view grant", async ({ page, browser }, info) => {
  const owner = await createLocalOwnerFixture(page, "Expense PDF QA");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const client = createClient<Database>(url, key, options);
  expect((await client.auth.signInWithPassword({ email: owner.email, password: owner.password })).error).toBeNull();

  await page.goto("/accounts?period=All+time");
  await page.getByRole("button", { name: "Record expense", exact: true }).first().click();
  const form = page.getByRole("dialog", { name: "Record expense" });
  const bill = form.getByLabel("Bill photo or PDF", { exact: true });
  const save = form.getByRole("button", { name: "Save expense" });
  await form.getByLabel("Amount (₹)").fill("1200");
  await form.getByLabel("Description").fill("PDF supplies bill");
  await bill.setInputFiles({ name: "invalid.pdf", mimeType: "application/pdf", buffer: Buffer.from("invalid PDF") });
  await expect(form.getByRole("alert")).toContainText("Choose a valid PDF.");
  await expect(save).toBeDisabled();
  const pdf = testBill();
  await bill.setInputFiles({ name: "supplies.pdf", mimeType: "application/pdf", buffer: pdf });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(form).toBeHidden();

  const saved = await client.from("account_entries").select("id,photo,record_date").eq("project_id", owner.siteId).single();
  expect(saved.error).toBeNull();
  const { id, photo: path } = saved.data!;
  expect(path).toContain(`${owner.siteId}/accounts/${id}/`);
  expect(path).toMatch(/\.pdf$/);

  await page.reload();
  let failRead = true;
  let releaseRead = () => {};
  const finishRead = new Promise<void>(resolve => { releaseRead = resolve; });
  await page.route("**/storage/v1/object/constat-private-media/**/*.pdf*", async route => {
    await finishRead;
    if (failRead) await route.fulfill({ status: 401, json: { statusCode: "401", message: "JWT expired" } });
    else await route.continue();
  });
  const view = page.getByRole("button", { name: "View expense SITE-0001" });
  await view.click();
  const details = page.getByRole("dialog", { name: /^Expense ·/ });
  await expect(details.getByText("Loading attachment…")).toBeVisible();
  releaseRead();
  await expect(details.getByRole("alert")).toContainText("This private attachment could not be loaded.");
  const openPdf = details.getByRole("link", { name: "Open PDF" });
  await expect(openPdf).toHaveCount(0);
  failRead = false;
  await details.getByRole("button", { name: "Retry attachment" }).click();
  const canvas = details.getByRole("img", { name: "Expense bill page 1 of 1" });
  await expect(canvas).toBeVisible({ timeout: 15000 });
  // The fixture has one line of black text in the top third of a white page.
  expect(await canvas.evaluate((element: HTMLCanvasElement) => {
    const { width, height } = element;
    const data = element.getContext("2d")!.getImageData(0, 0, width, Math.floor(height / 3)).data;
    let ink = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] < 80 && data[i + 3] > 0) ink++;
    return ink > 100 && ink < data.length / 8;
  })).toBe(true);
  await expect(openPdf).toHaveAttribute("href", /^blob:/);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    for (const text of ["₹1,200", displayDate(saved.data!.record_date), "SITE-0001"])
      await expect(details.getByText(text, { exact: true })).toBeInViewport();
    await expect(canvas).toBeInViewport();
    await expect(openPdf).toBeInViewport();
    expect(await details.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await details.screenshot({ path: info.outputPath(`expense-bill-${width}.png`) });
  }
  await details.getByRole("button", { name: "Zoom in on bill" }).click();
  const preview = details.getByRole("region", { name: "Bill preview" });
  expect(await preview.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  await details.getByRole("button", { name: "Fit bill to width" }).click();
  const download = page.waitForEvent("download");
  await details.getByRole("link", { name: "Download" }).click();
  const downloaded = await download;
  expect(downloaded.suggestedFilename()).toBe("Expense bill.pdf");
  expect(await readFile((await downloaded.path())!)).toEqual(pdf);
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
  await expect(view).toBeFocused();

  // Simulate an unavailable renderer while keeping the authorized PDF intact.
  await page.evaluate(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: Parameters<typeof getContext>) {
      return this.closest(".expense-pdf") ? null : getContext.apply(this, args);
    } as typeof getContext;
  });
  await page.getByRole("button", { name: "Open bill" }).click();
  await expect(details.getByRole("status")).toContainText(/preview unavailable/i);
  const fileUrl = await openPdf.getAttribute("href");
  expect(fileUrl).toMatch(/^blob:/);
  // Chromium's headless shell downloads PDF navigations. Full browsers open a PDF tab.
  const opensInTab = await page.evaluate(() => navigator.pdfViewerEnabled);
  if (opensInTab) {
    const opened = page.waitForEvent("popup", { timeout: 6000 });
    await openPdf.click();
    const fallback = await opened;
    await expect(fallback).toHaveURL(fileUrl!);
    await fallback.close();
  } else {
    const fallback = page.waitForEvent("download", { timeout: 6000 });
    await openPdf.click();
    const file = await fallback;
    expect(file.url()).toBe(fileUrl);
    expect(await readFile((await file.path())!)).toEqual(pdf);
  }
  await expect(details.getByText("SITE-0001")).toBeVisible();
  await page.keyboard.press("Escape");

  const storage = client.storage.from(PRIVATE_MEDIA_BUCKET);
  const downloadedFromStorage = await storage.download(path!);
  expect(downloadedFromStorage.error).toBeNull();
  expect(downloadedFromStorage.data?.type).toBe("application/pdf");
  expect((await createClient<Database>(url, key, options).storage.from(PRIVATE_MEDIA_BUCKET).download(path!)).error).toBeTruthy();
  const signed = await storage.createSignedUrl(path!, 3);
  expect(signed.error).toBeNull();
  const retrieveSigned = () => fetch(signed.data!.signedUrl, { cache: "no-store" }).then(response => response.ok);
  expect(await retrieveSigned()).toBe(true);
  await expect.poll(retrieveSigned, { timeout: 8000 }).toBe(false);

  const readerEmail = `qa-pdf-reader-${crypto.randomUUID()}@example.test`;
  const readerPassword = `Local-Reader-${crypto.randomUUID()}!`;
  expect((await owner.admin.from("employee_invitations").insert({
    organization_id: owner.organizationId, invitee_email: readerEmail,
    expires_at: new Date(Date.now() + 86400000).toISOString(),
  })).error).toBeNull();
  const reader = await createConfirmedLocalUser(owner.admin, { email: readerEmail, password: readerPassword,
    user_metadata: { full_name: "Expense PDF restricted reader" } });
  expect(reader.error).toBeNull();
  const readerId = reader.data.user!.id;
  expect((await owner.admin.from("organization_memberships").insert({
    organization_id: owner.organizationId, profile_id: readerId, role: "employee", status: "approved",
    approved_at: new Date().toISOString(),
  })).error).toBeNull();
  expect((await client.from("project_memberships").insert({
    organization_id: owner.organizationId, project_id: owner.siteId, profile_id: readerId,
    status: "active", tracking_view_metric_ids: ["machinery"], tracking_metric_ids: [],
  })).error).toBeNull();
  const restricted = createClient<Database>(url, key, options);
  expect((await restricted.auth.signInWithPassword({ email: readerEmail, password: readerPassword })).error).toBeNull();
  expect((await restricted.from("account_entries").select("id").eq("id", id)).data).toEqual([]);
  expect((await restricted.storage.from(PRIVATE_MEDIA_BUCKET).download(path!)).error).toBeTruthy();
  expect((await restricted.storage.from(PRIVATE_MEDIA_BUCKET).createSignedUrl(path!, 60)).error).toBeTruthy();

  const context = await browser.newContext();
  try {
    const readerPage = await context.newPage();
    const origin = new URL(page.url()).origin;
    await readerPage.goto(`${origin}/login`);
    await readerPage.getByRole("textbox", { name: /Email Address/ }).fill(readerEmail);
    await readerPage.locator('input[name="password"]').fill(readerPassword);
    await readerPage.getByRole("button", { name: "Login", exact: true }).click();
    await expect(readerPage).toHaveURL(/\/on-site$/);
    await readerPage.goto(`${origin}/accounts?expense=${id}`);
    await expect(readerPage.getByRole("heading", { name: "Tracking metric unavailable" })).toBeVisible();
    await expect(readerPage.getByRole("dialog", { name: /^Expense ·/ })).toHaveCount(0);
  } finally {
    await context.close();
  }
});
