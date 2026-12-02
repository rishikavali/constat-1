import { expect, test, type Page } from "@playwright/test";

async function setupBridgeWorks(page: Page) {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/custom-tracking");
  await page.getByRole("button", { name: "Add group" }).click();
  await page.getByLabel("Group name").fill("Bridge Works");
  await page.getByRole("button", { name: "Create group" }).click();

  await page.getByRole("button", { name: "Add tracker to Bridge Works" }).click();
  let form = page.getByRole("dialog", { name: "Add custom tracker" });
  await form.getByRole("textbox", { name: "Tracker name" }).fill("Piers");
  await form.getByRole("combobox", { name: "What do you want to track?" }).selectOption("register");
  await form.getByRole("button", { name: "Add tracker" }).click();

  await page.getByRole("button", { name: "Add tracker to Bridge Works" }).click();
  form = page.getByRole("dialog", { name: "Add custom tracker" });
  await form.getByRole("textbox", { name: "Tracker name" }).fill("Concrete pour log");
  await form.getByRole("button", { name: "Add tracker" }).click();
  await page.getByRole("button", { name: "Actions for Concrete pour log" }).click();
  await page.getByRole("menuitem", { name: "Edit fields" }).click();
  return page.getByRole("dialog", { name: "Concrete pour log" });
}

for (const { name, width, height } of [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
]) {
  for (const detailsOpen of [false, true]) test(`Add field menu fits ${name} with details ${detailsOpen ? "expanded" : "collapsed"}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const editor = await setupBridgeWorks(page);
    const trigger = editor.getByRole("button", { name: "Add field" });
    if (detailsOpen) await editor.getByText("Tracker details").click();
    await trigger.click();
      const menu = page.getByRole("menu", { name: "Add field" });
      const piers = menu.getByRole("menuitem", { name: "Piers" });
      await expect(piers).toBeVisible();
      const placement = await page.evaluate(() => {
        const dialog = document.querySelector<HTMLElement>(".modal:has(.metric-configuration-form)")!;
        const menu = document.querySelector<HTMLElement>(".metric-add-field-menu")!;
        const trigger = document.querySelector<HTMLElement>(".metric-add-field")!;
        const item = Array.from(menu.querySelectorAll<HTMLElement>("[role=menuitem]")).at(-1)!;
        const d = dialog.getBoundingClientRect();
        const m = menu.getBoundingClientRect();
        const t = trigger.getBoundingClientRect();
        const i = item.getBoundingClientRect();
        return { dialogTop: d.top, dialogBottom: d.bottom, menuTop: m.top, menuBottom: m.bottom,
          triggerTop: t.top, triggerBottom: t.bottom, itemBottom: i.bottom,
          menuScrollHeight: menu.scrollHeight, menuClientHeight: menu.clientHeight };
      });
      expect.soft(placement.menuTop, JSON.stringify(placement)).toBeGreaterThanOrEqual(placement.dialogTop - 1);
      expect.soft(placement.menuBottom, JSON.stringify(placement)).toBeLessThanOrEqual(placement.dialogBottom + 1);
      if (placement.triggerTop - placement.dialogTop > placement.dialogBottom - placement.triggerBottom)
        expect(placement.menuTop).toBeLessThan(placement.triggerTop);
      if (detailsOpen && name === "mobile") {
        await editor.locator(".metric-configuration-scroll").evaluate(element => { element.scrollTop += 24; });
        await expect(menu).toBeVisible();
        await expect.poll(async () => page.evaluate(() => {
          const menu = document.querySelector<HTMLElement>(".metric-add-field-menu")!.getBoundingClientRect();
          const trigger = document.querySelector<HTMLElement>(".metric-add-field")!.getBoundingClientRect();
          return Math.min(Math.abs(menu.bottom - trigger.top), Math.abs(menu.top - trigger.bottom));
        })).toBeLessThan(12);
      }
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
      await trigger.click();
      await page.getByRole("menu", { name: "Add field" }).getByRole("menuitem", { name: "Piers" }).click();
      await expect(editor.getByRole("textbox", { name: "Field name" }).last()).toHaveValue("Piers");
      await editor.getByRole("button", { name: "Save changes" }).click();
      await expect(editor).toHaveCount(0);
  });
}
