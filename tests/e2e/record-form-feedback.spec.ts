import { expect, test } from "@playwright/test";
import { businessDay } from "../../src/lib/entry-edit-window";
import { shiftDay } from "../../src/lib/format";
import { login } from "./helpers";
import { createLocalOwnerFixture } from "./local-owner-fixture";

test("a whitespace-only issue is rejected beside the field and retains the draft", async ({ page }) => {
  await login(page);
  await page.goto("/issues");
  const open = page.locator(".register-toolbar").getByRole("button", { name: "Report issue" });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Report issue" });
  const title = dialog.getByRole("textbox", { name: /^Issue/ });
  const details = dialog.getByRole("textbox", { name: "Details" });
  await dialog.getByRole("button", { name: "Report issue" }).click();
  await expect(title).toBeFocused();
  await expect(title).toHaveAccessibleDescription(/.+/);
  await title.fill("   ");
  await details.fill("Keep this QA draft.");
  await dialog.getByRole("button", { name: "Report issue" }).click();
  await expect(title).toBeFocused();
  await expect(title).toHaveAccessibleDescription("Enter an issue title.");
  await expect(details).toHaveValue("Keep this QA draft.");
});

test("an issue form only guards changed values and restores keyboard focus", async ({ page }) => {
  await login(page);
  await page.goto("/issues");
  const open = page.locator(".register-toolbar").getByRole("button", { name: "Report issue" });
  await open.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Report issue" });
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();

  await page.keyboard.press("Enter");
  const title = dialog.getByRole("textbox", { name: /^Issue/ });
  await title.fill("Disposable QA draft");
  await page.keyboard.press("Escape");
  const prompt = page.getByRole("alertdialog", { name: "Unsaved changes" });
  await expect(prompt).toBeVisible();
  await prompt.getByRole("button", { name: "Keep editing" }).click();
  await expect(title).toBeFocused();
  await expect(title).toHaveValue("Disposable QA draft");
  await title.fill("");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();

  await open.press("Enter");
  const due = dialog.getByRole("textbox", { name: "Target resolution date", exact: true });
  await due.fill("Partial date");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await prompt.getByRole("button", { name: "Discard changes" }).click();
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
});

test("a short mobile issue form keeps its final field and sticky actions reachable", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 460 });
  await login(page);
  await page.goto("/issues");
  await page.locator(".register-toolbar").getByRole("button", { name: "Report issue" }).click();
  const dialog = page.getByRole("dialog", { name: "Report issue" });
  const due = dialog.getByRole("textbox", { name: "Target resolution date", exact: true });
  await due.focus();
  const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
  await expect.poll(async () => {
    const field = (await due.boundingBox())!;
    const button = (await cancel.boundingBox())!;
    return field.y + field.height <= button.y && button.y + button.height <= 460;
  }).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await cancel.click();
  await expect(dialog).toBeHidden();
});

test("machinery validation identifies the first missing reading and the invalid closing reading", async ({ page }) => {
  await login(page);
  await page.goto("/daily-machinery-usage");
  await page.locator(".register-toolbar").getByRole("button", { name: "Record one machine" }).click();
  const dialog = page.getByRole("dialog", { name: "Record usage" });
  const fleet = dialog.getByRole("combobox", { name: /^Machine/ });
  await expect(fleet.locator("option")).not.toHaveCount(1);
  await fleet.selectOption({ index: 1 });
  const opening = dialog.getByRole("spinbutton", { name: /^Opening meter/ });
  const closing = dialog.getByRole("spinbutton", { name: /^Closing meter/ });
  const save = dialog.getByRole("button", { name: "Save usage" });
  await save.click();
  await expect(opening).toBeFocused();
  await expect(opening).toHaveAccessibleDescription(/Opening reading is required/);
  await opening.fill("50");
  await closing.fill("40");
  await save.click();
  await expect(closing).toBeFocused();
  await expect(closing).toHaveAccessibleDescription(/Closing meter must be greater/);
  await expect(opening).toHaveValue("50");
});

test("material stock feedback moves focus to quantity and preserves the entered notes", async ({ page }) => {
  await login(page);
  await page.goto("/steel");
  await page.locator(".register-toolbar").getByRole("button", { name: "Add Steel Entry" }).click();
  const dialog = page.getByRole("dialog");
  const type = dialog.getByRole("combobox", { name: /Transaction type/ });
  await type.selectOption({ label: "Consumed" });
  const quantity = dialog.getByRole("spinbutton", { name: /Quantity/ });
  const notes = dialog.getByRole("textbox", { name: /Notes/ });
  await quantity.fill("9999999");
  await notes.fill("Keep this stock entry draft.");
  await dialog.getByRole("button", { name: "Save record" }).click();
  await expect(quantity).toBeFocused();
  await expect(quantity).toHaveAccessibleDescription(/currently available|Insufficient stock/i);
  await expect(notes).toHaveValue("Keep this stock entry draft.");
});

test("a failed registered issue save preserves the draft and allows precisely one retry", async ({ page }) => {
  await createLocalOwnerFixture(page, "Issue form feedback QA");
  let writes = 0;
  let releaseFailure!: () => void;
  const waitForFailure = new Promise<void>(resolve => { releaseFailure = resolve; });
  await page.route("**/rest/v1/site_issues**", async route => {
    if (route.request().method() === "POST" && ++writes === 1) {
      await waitForFailure;
      await route.fulfill({ status: 503, json: { message: "Temporary QA write failure" } });
    } else {
      await route.continue();
    }
  });

  await page.goto("/issues?period=All+time");
  await page.locator(".register-toolbar").getByRole("button", { name: "Report issue" }).click();
  const dialog = page.getByRole("dialog", { name: "Report issue" });
  const title = dialog.getByRole("textbox", { name: /^Issue/ });
  const details = dialog.getByRole("textbox", { name: "Details" });
  await title.fill("QA gate latch failure");
  await details.fill("Retain these details after a failed write.");
  await dialog.getByRole("button", { name: "Report issue" }).click();
  await expect(dialog.getByRole("button", { name: "Saving…" })).toBeDisabled();
  await dialog.locator("form").dispatchEvent("submit");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(page.getByText("Issue reported.", { exact: true })).toHaveCount(0);
  expect(writes).toBe(1);

  releaseFailure();
  await expect(dialog.getByRole("alert")).toContainText("Temporary QA write failure");
  await expect(title).toHaveValue("QA gate latch failure");
  await expect(details).toHaveValue("Retain these details after a failed write.");
  await dialog.getByRole("button", { name: "Report issue" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Issue reported.", { exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "View QA gate latch failure" })).toHaveCount(1);
  expect(writes).toBe(2);
});

test("a long custom entry keeps its final field, validation and actions reachable at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 460 });
  await login(page);
  const metricId = "qa-inspection-record";
  const finalLabel = "InspectionDocumentationReferenceForInstalledSafetyEquipmentAcrossTheEntireProjectSite";
  await page.evaluate(({ metricId, finalLabel }) => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const projectId = db.projects[0].id;
    const stamp = new Date().toISOString();
    db.customTrackingDefinitions.push({
      id: metricId, projectId, name: "QA inspection", description: "", dataType: "text", unit: "",
      showOnDashboard: false, status: "Active", createdAt: stamp, updatedAt: stamp,
      parameters: Array.from({ length: 12 }, (_, index) => ({
        id: `field-${index}`, name: index === 11 ? finalLabel : `Field ${index + 1}`, dataType: "text",
        unit: "", required: index === 11, showOnDashboard: false,
      })),
    });
    let workspace = db.trackingWorkspaces.find((item: { projectId: string }) => item.projectId === projectId);
    if (!workspace) {
      workspace = { id: projectId, projectId, defaultsVersion: 2, hiddenItems: [], customItems: [], createdAt: stamp, updatedAt: stamp };
      db.trackingWorkspaces.push(workspace);
    }
    workspace.customItems.push({ definitionId: metricId, group: "Site Operations" });
    localStorage.setItem(key, JSON.stringify(db));
  }, { metricId, finalLabel });

  await page.goto(`/custom-tracking/${metricId}`);
  await page.locator(".register-toolbar").getByRole("button", { name: "Add record" }).click();
  const dialog = page.getByRole("dialog", { name: "Add QA inspection record" });
  const field = dialog.getByRole("textbox", { name: new RegExp(finalLabel) });
  const save = dialog.getByRole("button", { name: "Save record" });
  await field.fill("   ");
  await save.click();
  await expect(field).toBeFocused();
  await expect(field).toHaveAccessibleDescription(`${finalLabel} is required.`);
  await expect.poll(() => dialog.evaluate(element => {
    const error = element.querySelector(".field-error")!.getBoundingClientRect();
    const actions = element.querySelector(".form-actions")!.getBoundingClientRect();
    const bounds = element.getBoundingClientRect();
    return { fits: error.right <= bounds.right, uncovered: error.bottom <= actions.top, horizontal: element.scrollWidth - element.clientWidth };
  })).toEqual({ fits: true, uncovered: true, horizontal: 0 });
  await field.fill("QA safety equipment reference");
  await save.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("region", { name: "Records table" })).toContainText("QA safety equipment reference");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("attendance identifies and focuses the first employee who still needs a mark", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 650 });
  await login(page);
  await page.goto("/attendance");
  await page.getByRole("button", { name: "Mark attendance", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: /^(Mark|Edit) attendance$/ });
  await dialog.getByRole("textbox", { name: "Attendance date", exact: true }).fill(shiftDay(businessDay(), 1));
  const first = dialog.getByRole("group", { name: /^Attendance for/ }).first();
  await dialog.getByRole("button", { name: "Save attendance" }).click();
  await expect(first.getByRole("button", { name: "Present" })).toBeFocused();
  await expect(first).toHaveAccessibleDescription("Choose Present or Absent.");
  await first.getByRole("button", { name: "Present" }).click();
  await expect(first).not.toHaveAccessibleDescription("Choose Present or Absent.");
});
