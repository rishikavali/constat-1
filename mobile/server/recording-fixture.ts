import { randomUUID } from "node:crypto";
import type { TrackingParameter } from "@/lib/custom-tracking";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { emptyDatabase } from "@/lib/models";
import { localStack } from "./local-fixture";
import { makeMachineryFixture } from "./machinery-fixture";

const common = { unit: "", required: false, showOnDashboard: false };

export async function makeRecordingFixture(stack = localStack(), requireFollowUp = false) {
  const fixture = await makeMachineryFixture(stack, "Mobile Recording QA");
  const { ownerClient, admin, employee, north, south, history, companyId, date } = fixture;
  const customMaterial = randomUUID();
  const customActivity = randomUUID();
  const inspectionChoice = { id: randomUUID(), label: "Checked" };
  const materialFields: TrackingParameter[] = [
    { ...common, id: "type", name: "Transaction type", dataType: "text", required: true },
    { ...common, id: "quantity", name: "Quantity", dataType: "number", unit: "pcs", required: true },
    { ...common, id: "supplier", name: "Supplier", dataType: "text" },
    { ...common, id: "reference", name: "Reference", dataType: "text" },
    { ...common, id: "notes", name: "Notes", dataType: "text" },
  ];
  const activityFields: TrackingParameter[] = [
    { ...common, id: "machine", name: "Machine checked", dataType: "dropdown", sourceMetricId: "machinery", required: true },
    { ...common, id: "checked", name: "Check result", dataType: "dropdown", choices: [inspectionChoice], required: true },
    { ...common, id: "reading", name: "Clearance", dataType: "number", unit: "mm", required: true },
    { ...common, id: "next_check", name: "Follow-up date", dataType: "date", required: requireFollowUp },
    { ...common, id: "previous_notes", name: "Original QA notes", dataType: "text" },
  ];
  for (const [id, name, group, fields] of [
    [customMaterial, "QA Fasteners", "Materials", materialFields],
    [customActivity, "QA Equipment Inspection", "Site Operations", activityFields],
  ] as const) {
    const workspace = await ownerClient.from("project_tracking_workspaces").select("updated_at").eq("project_id", north).single();
    if (workspace.error) throw new Error(workspace.error.message);
    const result = await ownerClient.rpc("save_tracking_metric_with_role", {
      target_project_id: north, metric_id: id, metric_name: name, sidebar_group: group, metric_description: "",
      metric_parameters: fields, metric_role: "activity", metric_status: "active", save_mode: "create",
      expected_updated_at: null, expected_workspace_updated_at: workspace.data.updated_at,
    });
    if (result.error) throw new Error(result.error.message);
  }

  const source = emptyDatabase();
  const originalMarks = await ownerClient.rpc("save_technical_attendance_day", {
    target_project_id: north, target_date: fixture.previousDay,
    attendance_entries: fixture.roster.filter(row => row.project_id === north).map(row =>
      ({ employee_id: row.id, status: "absent", notes: "Earlier standard attendance" })),
  });
  if (originalMarks.error) throw new Error(originalMarks.error.message);
  const attendance = defaultMetricConfiguration(source, north, "attendance");
  const cement = defaultMetricConfiguration(source, north, "cement");
  const updated = await ownerClient.from("project_tracking_workspaces").update({ default_metric_overrides: [
    fixture.override,
    { ...attendance, parameters: [...attendance.parameters.map(field =>
      field.id === "status" ? { ...field, name: "Site attendance mark" } : field),
      { ...common, id: "qa_shift", name: "Shift", dataType: "text", required: true }] },
    { ...cement, parameters: cement.parameters.map(field => field.id === "quantity" ? { ...field, unit: "sacks" } : field) },
  ] }).eq("project_id", north).select("id").single();
  if (updated.error) throw new Error(updated.error.message);

  const view = ["attendance", "daily-machinery-usage", "diesel", "steel", "cement", "accounts", "stores", "issues",
    "daily-work-notes", "labour"];
  for (const site of [north, south]) {
    const edit = site === north ? [...view, `custom:${fixture.workItem}`, `custom:${customMaterial}`, `custom:${customActivity}`] : [];
    const result = await ownerClient.from("project_memberships").update({
      tracking_view_metric_ids: site === north ? [...edit, "machinery"] : view,
      tracking_metric_ids: edit, view_work_values: false,
    }).eq("project_id", site).eq("profile_id", employee.id).select("id").single();
    if (result.error) throw new Error(result.error.message);
  }
  const removed = await admin.from("project_memberships").delete().eq("project_id", history).eq("profile_id", employee.id);
  if (removed.error) throw new Error(removed.error.message);

  const items = await ownerClient.from("store_items").insert([
    { organization_id: companyId, project_id: north, name: "QA Plate Compactor", unit: "Nos", total_quantity: 2, status: "active" },
    { organization_id: companyId, project_id: south, name: "QA South Ladder", unit: "Nos", total_quantity: 1, status: "active" },
  ]).select("id,project_id");
  if (items.error) throw new Error(items.error.message);
  const northStore = items.data.find(row => row.project_id === north)!.id;
  const southStore = items.data.find(row => row.project_id === south)!.id;
  const southUsage = await ownerClient.from("store_usage").insert({
    organization_id: companyId, project_id: south, store_item_id: southStore, record_date: date, used: true,
  });
  if (southUsage.error) throw new Error(southUsage.error.message);
  const southIssue = await ownerClient.from("site_issues").insert({
    organization_id: companyId, project_id: south, record_date: date, title: "QA South fence check", description: "", status: "open",
  });
  if (southIssue.error) throw new Error(southIssue.error.message);
  return { ...fixture, customMaterial, customActivity, inspectionChoice, activityFields, northStore, southStore };
}
