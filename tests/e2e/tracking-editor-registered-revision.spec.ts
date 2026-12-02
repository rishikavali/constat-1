import { expect, test } from "@playwright/test";
import { createLocalOwnerFixture } from "./local-owner-fixture";

test("registered tracker edits survive a prior save and first linked entry, while a stale tab is rejected", async ({ page }) => {
  test.setTimeout(180000);
  const { admin, siteId } = await createLocalOwnerFixture(page, "Tracking revision QA");
  const requests: Array<{ expectedMetric: string | null; expectedWorkspace: string | null; status?: number; error?: string }> = [];
  page.on("request", request => {
    if (!request.url().includes("/rpc/save_tracking_metric_with_role")) return;
    const body = request.postDataJSON();
    requests.push({ expectedMetric: body.expected_updated_at, expectedWorkspace: body.expected_workspace_updated_at });
  });
  page.on("response", async response => {
    if (!response.url().includes("/rpc/save_tracking_metric_with_role")) return;
    const last = requests.at(-1);
    if (last) { last.status = response.status(); if (!response.ok()) last.error = await response.text(); }
  });

  await page.goto("/custom-tracking");
  await page.getByRole("button", { name: "Add group" }).click();
  await page.getByLabel("Group name").fill("Bridge Works");
  await page.getByRole("button", { name: "Create group" }).click();
  await page.getByRole("button", { name: "Add tracker to Bridge Works" }).click();
  let form = page.getByRole("dialog", { name: "Add custom tracker" });
  await form.getByRole("textbox", { name: "Tracker name" }).fill("Piers");
  await form.getByRole("combobox", { name: "What do you want to track?" }).selectOption("register");
  await form.getByRole("button", { name: "Add tracker" }).click();
  await expect(form).toHaveCount(0);
  await page.getByRole("button", { name: "Add tracker to Bridge Works" }).click();
  form = page.getByRole("dialog", { name: "Add custom tracker" });
  await form.getByRole("textbox", { name: "Tracker name" }).fill("Concrete pour log");
  await form.getByRole("button", { name: "Add field" }).click();
  await page.getByRole("menu", { name: "Add field" }).getByRole("menuitem", { name: "Piers" }).click();
  await form.getByRole("textbox", { name: "Field name" }).last().fill("Pier");
  await form.getByRole("button", { name: "Add tracker" }).click();
  await expect(form).toHaveCount(0);

  const definitions = await admin.from("custom_tracking_definitions").select("id,name,updated_at,parameters")
    .eq("project_id", siteId).in("name", ["Piers", "Concrete pour log"]);
  expect(definitions.error).toBeNull();
  const piersId = definitions.data!.find(row => row.name === "Piers")!.id;
  const pourId = definitions.data!.find(row => row.name === "Concrete pour log")!.id;

  await page.goto(`/custom-tracking/${piersId}`);
  await page.getByRole("button", { name: "Add record" }).first().click();
  let entry = page.getByRole("dialog", { name: "Add Piers record" });
  await entry.getByRole("textbox", { name: "Name" }).fill("P1");
  await entry.getByRole("button", { name: "Save record" }).click();
  await expect(entry).toHaveCount(0);

  await page.goto("/custom-tracking");
  await page.getByRole("button", { name: "Actions for Concrete pour log" }).click();
  await page.getByRole("menuitem", { name: "Edit fields" }).click();
  let editor = page.getByRole("dialog", { name: "Concrete pour log" });
  await editor.getByRole("button", { name: "Add field" }).click();
  await page.getByRole("menu", { name: "Add field" }).getByRole("menuitem", { name: "Number" }).click();
  await editor.getByRole("textbox", { name: "Field name" }).last().fill("Concrete Poured");
  await editor.getByRole("textbox", { name: "Unit" }).fill("m³");
  await editor.getByRole("button", { name: "Add field" }).click();
  await page.getByRole("menu", { name: "Add field" }).getByRole("menuitem", { name: "Text" }).click();
  await editor.getByRole("textbox", { name: "Field name" }).last().fill("Cement used");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor).toHaveCount(0);

  // A second edit in the same tab must use the revision returned by the first save.
  await page.getByRole("button", { name: "Actions for Concrete pour log" }).click();
  await page.getByRole("menuitem", { name: "Edit fields" }).click();
  editor = page.getByRole("dialog", { name: "Concrete pour log" });
  await editor.getByText("Tracker details").click();
  await editor.getByRole("textbox", { name: "Description" }).fill("Concrete work tracked by pier");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor).toHaveCount(0);

  await page.goto(`/custom-tracking/${pourId}`);
  await page.getByRole("button", { name: "Add record" }).first().click();
  entry = page.getByRole("dialog", { name: "Add Concrete pour log record" });
  await entry.getByRole("combobox", { name: "Pier" }).click();
  await page.getByRole("listbox", { name: "Pier" }).getByRole("option", { name: "P1" }).click();
  await entry.getByRole("textbox", { name: "Details" }).fill("Pier foundation");
  await entry.getByRole("spinbutton", { name: /Concrete Poured/ }).fill("12");
  await entry.getByRole("textbox", { name: "Cement used" }).fill("8 bags");
  await entry.getByRole("button", { name: "Save record" }).click();
  await expect(entry).toHaveCount(0);

  await page.locator("aside.sidebar").getByRole("button", { name: "Settings" }).click();
  await page.locator("aside.sidebar").getByRole("link", { name: "Tracking setup" }).click();
  await page.getByRole("button", { name: "Actions for Concrete pour log" }).click();
  await page.getByRole("menuitem", { name: "Edit fields" }).click();
  editor = page.getByRole("dialog", { name: "Concrete pour log" });
  await editor.getByText("Tracker details").click();
  await editor.getByRole("textbox", { name: "Description" }).fill("Concrete work tracked by pier and shift");
  const beforeSave = await admin.from("custom_tracking_definitions").select("updated_at,configuration_version")
    .eq("project_id", siteId).eq("id", pourId).single();
  expect(beforeSave.error).toBeNull();
  const workspaceBeforeSave = await admin.from("project_tracking_workspaces").select("updated_at")
    .eq("project_id", siteId).single();
  expect(workspaceBeforeSave.error).toBeNull();
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor).toHaveCount(0);
  expect(requests.at(-1)).toMatchObject({
    expectedMetric: beforeSave.data!.updated_at,
    expectedWorkspace: workspaceBeforeSave.data!.updated_at,
    status: 200,
  });
  await page.reload();
  const persisted = await admin.from("custom_tracking_definitions").select("description")
    .eq("project_id", siteId).eq("id", pourId).single();
  expect(persisted.data?.description).toBe("Concrete work tracked by pier and shift");

  // Two tabs starting at the same configuration: only the first may commit.
  const staleTab = await page.context().newPage();
  await staleTab.goto("/custom-tracking");
  await staleTab.getByRole("button", { name: "Actions for Concrete pour log" }).click();
  await staleTab.getByRole("menuitem", { name: "Edit fields" }).click();
  const staleEditor = staleTab.getByRole("dialog", { name: "Concrete pour log" });
  await staleEditor.getByText("Tracker details").click();
  await staleEditor.getByRole("textbox", { name: "Description" }).fill("Unsaved stale-tab draft");

  await page.getByRole("button", { name: "Actions for Concrete pour log" }).click();
  await page.getByRole("menuitem", { name: "Edit fields" }).click();
  editor = page.getByRole("dialog", { name: "Concrete pour log" });
  await editor.getByText("Tracker details").click();
  await editor.getByRole("textbox", { name: "Description" }).fill("Newer saved description");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor).toHaveCount(0);

  await staleEditor.getByRole("button", { name: "Save changes" }).click();
  await expect(staleEditor.getByRole("alert")).toContainText("This metric changed in another session");
  await expect(staleEditor.getByRole("textbox", { name: "Description" })).toHaveValue("Unsaved stale-tab draft");
  const finalDefinition = await admin.from("custom_tracking_definitions").select("description")
    .eq("project_id", siteId).eq("id", pourId).single();
  expect(finalDefinition.data?.description).toBe("Newer saved description");
});
