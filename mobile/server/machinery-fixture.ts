import { randomUUID } from "node:crypto";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { shiftDay } from "@/lib/format";
import { emptyDatabase } from "@/lib/models";
import { defaultMetricOverrideSchema } from "@/lib/tracking-workspace";
import { localStack, makeFixture } from "./local-fixture";

export async function makeMachineryFixture(stack = localStack(), label = "Mobile Machinery QA") {
  const fixture = await makeFixture(stack, label);
  const { ownerClient, admin, north, south, companyId, employee, coAdmin, date } = fixture;
  const grants = ["attendance", "daily-machinery-usage", "diesel"];
  for (const [site, user, view, edit] of [
    [north, employee.id, grants, grants],
    [south, employee.id, grants, []],
    [north, coAdmin.id, ["diesel"], []],
  ] as const) {
    const assignment = await ownerClient.from("project_memberships")
      .update({ tracking_view_metric_ids: [...view], tracking_metric_ids: [...edit] })
      .eq("project_id", site).eq("profile_id", user).select("id").single();
    if (assignment.error) throw new Error(assignment.error.message);
  }
  const fleet = await ownerClient.from("machines").insert([
    { organization_id: companyId, project_id: north, name: "QA Excavator", type: "Excavator", meter_unit: "Hours" },
    { organization_id: companyId, project_id: north, name: "QA Site Tractor", type: "Tractor", meter_unit: "Kilometres" },
  ]).select("id,name");
  if (fleet.error) throw new Error(fleet.error.message);
  const hours = fleet.data.find(machine => machine.name === "QA Excavator")!.id;
  const kilometres = fleet.data.find(machine => machine.name === "QA Site Tractor")!.id;
  const previousDay = shiftDay(date, -1);
  const usage = defaultMetricConfiguration(emptyDatabase(), north, "daily-machinery-usage");
  const previous = await ownerClient.from("default_tracking_entries").insert({
    id: randomUUID(), organization_id: companyId, project_id: north, metric_id: usage.id, record_date: previousDay, definition: usage,
    field_values: { machineId: hours, machineName: "QA Excavator", date: previousDay, status: "Used", method: "Meter readings",
      unit: "Hours", opening: "90", closing: "98", quantity: "8", remarks: "" },
  });
  if (previous.error) throw new Error(previous.error.message);

  const configuredMachine = randomUUID();
  const machineDefinition = defaultMetricConfiguration(emptyDatabase(), south, "machinery");
  const machine = await ownerClient.from("default_tracking_entries").insert({
    id: configuredMachine, organization_id: companyId, project_id: south, metric_id: "machinery", definition: machineDefinition, record_date: date,
    field_values: { name: "QA South Mixer", type: "Concrete Mixer", status: "Active", identification: "QA" },
  });
  if (machine.error) throw new Error(machine.error.message);
  const southUsage = await ownerClient.from("default_tracking_entries").insert({
    id: randomUUID(), organization_id: companyId, project_id: south, metric_id: usage.id, record_date: date, definition: usage,
    field_values: { machineId: configuredMachine, machineName: "QA South Mixer", date, status: "Used", method: "Meter readings",
      unit: "Hours", opening: "10", closing: "11", quantity: "1", remarks: "" },
  });
  if (southUsage.error) throw new Error(southUsage.error.message);

  const fieldId = "qa_fuel_slip";
  const diesel = defaultMetricConfiguration(emptyDatabase(), north, "diesel");
  const extra = { id: fieldId, name: "Fuel slip", dataType: "text" as const, unit: "", required: false, showOnDashboard: false };
  const override = { ...diesel, parameters: [...diesel.parameters, extra] };
  const settings = await ownerClient.from("project_tracking_workspaces").update({ default_metric_overrides: [override] })
    .eq("project_id", north).select("id").single();
  if (settings.error) throw new Error(settings.error.message);
  const southSettings = await ownerClient.from("project_tracking_workspaces").insert({
    id: south, organization_id: companyId, project_id: south, default_metric_overrides: [override],
  }).select("default_metric_overrides").single();
  if (southSettings.error) throw new Error(southSettings.error.message);
  const snapshots = southSettings.data.default_metric_overrides;
  const southDiesel = defaultMetricOverrideSchema.parse(Array.isArray(snapshots) ? snapshots[0] : null);
  const seedDiesel = await ownerClient.from("default_tracking_entries").insert({
    id: randomUUID(), organization_id: companyId, project_id: south, metric_id: "diesel", record_date: date,
    definition: southDiesel,
    field_values: { machineId: configuredMachine, date, litres: "3", costPerLitre: "100", meterReading: "11", notes: "South QA only" },
    meter_unit: "Hours",
  });
  if (seedDiesel.error) throw new Error(seedDiesel.error.message);
  return { ...fixture, hours, kilometres, configuredMachine, previousDay, fieldId, override, admin };
}
