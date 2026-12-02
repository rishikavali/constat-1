import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { PRIVATE_MEDIA_BUCKET } from "../../src/lib/supabase/media";
import { createLocalOwnerFixture } from "./local-owner-fixture";

const png = readFileSync(new URL("../fixtures/attachment-valid.png", import.meta.url));

test("registered PNG bill saves, previews, and downloads from local private Storage", async ({ page }) => {
  const owner = await createLocalOwnerFixture(page, "Expense PNG QA");
  await page.goto("/accounts?period=All+time");
  await page.getByRole("button", { name: "Record expense", exact: true }).first().click();
  const form = page.getByRole("dialog", { name: "Record expense" });
  await form.getByLabel("Amount (₹)").fill("1200");
  await form.getByLabel("Description").fill("Synthetic PNG bill");
  await form.getByLabel("Bill photo or PDF").setInputFiles({ name: "bill.png", mimeType: "image/png", buffer: png });
  await form.getByRole("button", { name: "Save expense" }).click();
  await expect(form).toBeHidden();

  const saved = await owner.admin.from("account_entries").select("photo").eq("project_id", owner.siteId).single();
  expect(saved.error).toBeNull();
  expect(saved.data!.photo).toMatch(/\/accounts\/.*\.jpg$/);
  await page.reload();
  await page.getByRole("button", { name: "View expense SITE-0001" }).click();
  const details = page.getByRole("dialog", { name: /^Expense ·/ });
  await details.getByRole("button", { name: "Open expense bill" }).click();
  const viewer = page.getByRole("dialog", { name: "Expense bill" });
  const image = viewer.getByRole("img", { name: "Expense bill" });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBe(2);

  const download = page.waitForEvent("download");
  await viewer.getByRole("button", { name: "Download" }).click();
  const downloaded = await download;
  expect(downloaded.suggestedFilename()).toBe("Expense bill.jpeg");
  const bytes = await readFile((await downloaded.path())!);
  expect(bytes.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  expect(bytes).not.toEqual(png);
  const stored = await owner.admin.storage.from(PRIVATE_MEDIA_BUCKET).download(saved.data!.photo);
  expect(stored.error).toBeNull();
  expect(Buffer.from(await stored.data!.arrayBuffer())).toEqual(bytes);
});
