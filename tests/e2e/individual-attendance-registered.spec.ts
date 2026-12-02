import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import type { Database } from "../../src/lib/supabase/database.types";
import { displayDate, today } from "../../src/lib/format";
import { createLocalOwnerFixture } from "./local-owner-fixture";

test("registered single-mark edits and deletes persist without replacing the day's roster", async ({ page }) => {
  const { email, password, siteId, organizationId } = await createLocalOwnerFixture(page, "Individual attendance QA");
  const owner = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  expect((await owner.auth.signInWithPassword({ email, password })).error).toBeNull();
  const { data: people, error: peopleError } = await owner.from("technical_employees").insert(
    ["First QA employee", "Second QA employee"].map(name => ({
      organization_id: organizationId, project_id: siteId, name, designation: "Engineer",
    })),
  ).select("id,name");
  expect(peopleError).toBeNull();
  const date = today();
  const first = people!.find(person => person.name === "First QA employee")!;
  const second = people!.find(person => person.name === "Second QA employee")!;
  const snapshot = await owner.rpc("read_technical_attendance_day", { target_project_id: siteId, target_date: date });
  expect(snapshot.error).toBeNull();
  const { revision } = snapshot.data as { revision: string };
  const { error: marksError } = await owner.rpc("save_web_technical_attendance_day", {
    target_project_id: siteId, target_date: date,
    expected_revision: revision, target_submission_id: crypto.randomUUID(),
    attendance_entries: [first, second].map(person => ({ employee_id: person.id, status: "present", notes: person.name })),
  });
  expect(marksError).toBeNull();

  await page.goto(`/attendance?employeeId=${first.id}&period=Today`);
  const view = page.getByRole("button", { name: /View attendance for First QA employee/ });
  await view.click();
  const detail = page.getByRole("dialog", { name: `First QA employee · ${displayDate(date)}` });
  await detail.getByRole("button", { name: "Edit record" }).click();
  const edit = page.getByRole("dialog", { name: "Edit attendance · First QA employee" });
  await edit.getByLabel("Attendance").selectOption("Absent");
  await edit.getByLabel("Notes").fill("Correction saved by the QA admin");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(detail).toContainText("Correction saved by the QA admin");
  await page.reload();
  await expect(detail).toContainText("Absent");
  await detail.getByRole("button", { name: "Delete record" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete record" }).click();
  await expect(detail).toBeHidden();
  await expect.poll(() => new URL(page.url()).searchParams.has("viewDate")).toBe(false);

  await page.reload();
  await expect(page.locator(".attendance-days-table")).toContainText("Not recorded");
  const { data, error } = await owner.from("technical_attendance").select("employee_id,status,notes").eq("project_id", siteId);
  expect(error).toBeNull();
  expect(data).toEqual([{ employee_id: second.id, status: "present", notes: second.name }]);
});
