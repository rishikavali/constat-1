import { expect, test, type Page } from "@playwright/test";
import { displayDate, shiftDay } from "../../src/lib/format";
import type { Database } from "../../src/lib/models";
import { login } from "./helpers";

const captions = ["South footing", "Rebar cage", "Excavation", "Site approach", "Deck works", "Drainage", "Canal works", "North approach"];
const photos = [
  "/images/demo-earth-work.jpg",
  "/images/landing/constat-crane-building.png",
  "/images/constat-feature-bridge-background.png",
  "/images/hero-sequence/constat-hero-road.png",
  "/images/hero-sequence/constat-hero-bridge.png",
  "/images/hero-sequence/constat-hero-box-drain.png",
  "/images/hero-sequence/constat-hero-canal.png",
  "/images/hero-sequence/constat-hero-railway.png",
];

async function seedOnSite(page: Page) {
  await page.goto("/demo-login");
  await page.getByRole("button", { name: "Explore as Super Admin" }).click();
  await page.waitForURL(/\/dashboard(?:\?|$)/);
  const onSite = page.locator(".dashboard-daily-report--overview");
  await expect(onSite).toBeVisible();
  const today = await onSite.getByLabel("Choose report date").inputValue();
  const dates = await page.evaluate(({ today, captions, photos }) => {
    const key = "constat.database.v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    const diary = db.defaultTrackingEntries.find((row: { id: string }) => row.id === "demo-work-diary-entry");
    const usage = db.defaultTrackingEntries.find((row: { metricId: string }) => row.metricId === "daily-machinery-usage");
    const days = [0, 1, 2, 3].map(offset => {
      const day = new Date(`${today}T12:00:00Z`);
      day.setUTCDate(day.getUTCDate() - offset);
      return day.toISOString().slice(0, 10);
    });
    db.defaultTrackingEntries = db.defaultTrackingEntries.filter((row: { metricId: string; date: string }) =>
      !days.includes(row.date) || !["daily-work-notes", "daily-machinery-usage"].includes(row.metricId));
    const names = ["Crawler excavator", "Concrete mixer", "Backhoe loader", "Tractor", "Tipper", "Crane",
      "Road roller", "Concrete pump", "Long-reach hydraulic excavator", "Motor grader"];
    const types = ["Excavator", "Mixer", "Loader", "Tractor", "Truck", "Mobile crane", "Compactor",
      "Pump", "Heavy earthmoving equipment", "Grader"];
    for (const [index, name] of names.entries()) {
      db.machines.push({ ...db.machines[0], id: `qa-machine-${index}`, name, type: types[index] });
    }
    [1, 5, 10].forEach((count, dayIndex) => {
      const date = days[dayIndex];
      const photoCount = [0, 7, 8][dayIndex];
      db.defaultTrackingEntries.push({
        ...diary,
        id: `qa-diary-${dayIndex}`,
        date,
        values: {
          works: dayIndex === 0 ? "Pier footing levels checked." : dayIndex === 1
            ? "Excavated the south footing.\nTied the rebar cage.\nCured the north pier."
            : "Verified reinforcement spacing and cover blocks along the entire western retaining wall before the engineer’s inspection.\nChecked shuttering alignment across the access road and left the approved clearance for the drainage crew.\nUpdated the excavation handover with the survey team and noted the protected utility route.",
          remarks: dayIndex === 0 ? "" : dayIndex === 1 ? "Rock at the south footing needs further inspection."
            : "The engineering team requested a second level check before concrete placement. The next shift will review the revised sequence and verify that the pedestrian access route stays open.",
        },
        diaryPhotos: photos.slice(0, photoCount).map((path, index) => ({ id: crypto.randomUUID(), path, caption: captions[index] })),
      });
      for (let index = 0; index < count; index++) {
        db.defaultTrackingEntries.push({ ...usage, id: `qa-usage-${dayIndex}-${index}`, date, values: {
          ...usage.values,
          date,
          machineId: `qa-machine-${index}`,
          machineName: names[index],
          quantity: String(index + 3),
          unit: index === 4 ? "Kilometres" : "Hours",
        } });
      }
    });
    localStorage.setItem(key, JSON.stringify(db));
    return days;
  }, { today, captions, photos });
  await page.reload();
  return { onSite, dates };
}

test("On site counts other registers once and explains zero alongside saved daily records", async ({ page }, info) => {
  expect(new URL(info.project.use.baseURL!).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  await login(page);
  const card = page.locator(".dashboard-daily-report--overview");
  const picker = card.getByLabel("Choose report date");
  const today = await picker.inputValue();
  const activeDay = shiftDay(today, -2);
  const cardOnlyDay = shiftDay(today, -3);
  await page.evaluate(day => {
    const key = "constat.database.v1";
    const db: Database = JSON.parse(localStorage.getItem(key)!);
    // Leave attendance, labour, machinery usage and the diary in place on this day.
    db.diesel = db.diesel.filter(row => row.date !== day);
    db.accounts = db.accounts.filter(row => row.date !== day);
    localStorage.setItem(key, JSON.stringify(db));
  }, cardOnlyDay);
  await page.reload();

  const title = "Other registers with activity";
  const trigger = card.getByRole("button", { name: new RegExp(`^${title}`) });
  const panel = page.getByRole("dialog", { name: title });
  const explanation = "Each register with entries counts once, excluding attendance, labour counts, machinery usage and Work Diary shown separately on the card.";
  for (const [day, width] of [[activeDay, 1440], [cardOnlyDay, 390]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await picker.fill(day);
    await expect(trigger).toBeVisible();
    expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    if (day === cardOnlyDay) {
      for (const name of ["View attendance", "View labour count", "View usage sheet", "View diary entry"]) {
        await expect(card.getByRole("link", { name, exact: true })).toBeVisible();
      }
    }
    const count = Number(await trigger.locator(".register-activity-count").innerText());
    await trigger.click();
    await expect(panel).toHaveAccessibleDescription(`${displayDate(day)} · ${explanation}`);
    await expect(panel.getByRole("link")).toHaveCount(count);
    if (day === activeDay) {
      expect(count).toBeGreaterThan(0);
      await expect(panel.getByRole("link", { name: /Diesel Log.*3 entries/ })).toBeVisible();
    } else {
      expect(count).toBe(0);
      await expect(panel.getByText("No other registers have entries for this day.")).toBeVisible();
    }
    await panel.getByRole("button", { name: "Close" }).click();
    await expect(panel).toBeHidden();
  }
});

test("On site handles large diary galleries and machinery lists at representative widths", async ({ page }, info) => {
  expect(new URL(info.project.use.baseURL!).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/);
  const { onSite, dates } = await seedOnSite(page);
  const date = onSite.getByLabel("Choose report date");
  const machines = onSite.getByRole("region", { name: "Machinery usage table" });
  const diary = onSite.getByRole("region", { name: "Work Diary" });
  const workforce = onSite.getByRole("region", { name: "Workforce attendance" });
  const sizes = [1440, 820, 390];
  const scenarios = [[1, 0], [5, 7], [10, 8]] as const;

  for (const [index, [machineCount, photoCount]] of scenarios.entries()) {
    await date.fill(dates[index]);
    await expect(onSite.getByRole("heading", { level: 1 })).toHaveText(index === 0 ? "Today on site" : "On site");
    await expect(machines.getByRole("row")).toHaveCount(machineCount + 1);
    await expect(onSite.getByLabel(`${machineCount} ${machineCount === 1 ? "machine" : "machines"} used`)).toHaveText(String(machineCount));
    await expect(diary.getByRole("button", { name: /^Open work photo / })).toHaveCount(photoCount ? 3 : 0);
    if (photoCount) {
      await expect(diary.getByRole("listitem")).toHaveCount(3);
      await expect(diary.getByRole("button", { name: `+${photoCount - 3} more`, exact: true })).toBeVisible();
    } else {
      await expect(diary.getByText("Photos of work done")).toHaveCount(0);
    }
    for (const width of sizes) {
      await page.setViewportSize({ width, height: 950 });
      const layout = await onSite.evaluate(card => {
        const workforce = card.querySelector("#daily-report-workforce")!.closest("section")!.getBoundingClientRect();
        const machinery = card.querySelector("#daily-report-machinery")!.closest("section")!.getBoundingClientRect();
        const diary = card.querySelector("#daily-report-diary")!.closest("section")!.getBoundingClientRect();
        return {
          workforceAbove: workforce.bottom <= machinery.top,
          columnsAligned: Math.abs(machinery.top - diary.top) <= 1 && Math.abs(machinery.width - diary.width) <= 1,
          stacked: diary.top >= machinery.bottom,
          fits: card.scrollWidth <= card.clientWidth + 1,
          narrow: machinery.width > card.clientWidth / 2,
        };
      });
      expect(layout.workforceAbove && layout.fits).toBe(true);
      expect(layout.columnsAligned).toBe(!layout.narrow);
      expect(layout.stacked).toBe(layout.narrow);
      if (width !== 820) expect(layout.stacked).toBe(width === 390);
      if (process.env.CONSTAT_ON_SITE_SCREENSHOTS) {
        await date.blur();
        await onSite.screenshot({ path: `${process.env.CONSTAT_ON_SITE_SCREENSHOTS}/after-${machineCount}-machines-${photoCount}-photos-${width}.png` });
      }
    }
  }

  const more = diary.getByRole("button", { name: "+5 more", exact: true });
  await more.click();
  const gallery = page.getByRole("dialog", { name: "Photo of work done" });
  await expect(gallery.getByRole("status")).toHaveText("Photo 4 of 8");
  await expect(gallery.getByRole("img", { name: captions[3] })).toBeVisible();
  const next = gallery.getByRole("button", { name: "Next photo" });
  await next.click();
  await expect(next).toBeFocused();
  await expect(gallery.getByRole("status")).toHaveText("Photo 5 of 8");
  await gallery.getByRole("button", { name: "Previous photo" }).click();
  await expect(gallery.getByRole("status")).toHaveText("Photo 4 of 8");
  await gallery.getByRole("button", { name: "Zoom in" }).click();
  await expect(gallery.getByRole("button", { name: "Fit to screen" })).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), gallery.getByRole("button", { name: "Download" }).click()]);
  expect(download.suggestedFilename()).toBe("Photo of work done.png");
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await diary.getByRole("button", { name: "Open work photo 2: Rebar cage" }).click();
  await expect(gallery.getByRole("status")).toHaveText("Photo 2 of 8");
  await page.keyboard.press("Escape");

  await date.fill(dates[3]);
  await expect(onSite.getByText("No machinery usage recorded for this day.")).toBeVisible();
  await expect(diary.getByText("No diary entry for this day.")).toBeVisible();
  await expect(workforce).toBeVisible();
});
