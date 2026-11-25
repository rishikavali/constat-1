import { randomUUID } from "node:crypto";
import { z } from "zod";
import { coreParameters, defaultExtraParameters, defaultMetricConfiguration, trackingValuesFromRow,
  validateDefaultValues } from "@/lib/default-tracking";
import { calculatedDieselAmount, dieselAmount, dieselDisplayRate, recordedDieselAmounts } from "@/lib/diesel-amount";
import { dieselEntryMeterUnit, explicitDieselMeterUnit } from "@/lib/diesel-meter";
import { businessDay, earliestEntryDay, entryTimeError, entryRuleMessage } from "@/lib/entry-edit-window";
import { machineIdentity } from "@/lib/machine-register";
import { MACHINERY_USAGE_METRIC, machineryUsageUnitLabel, machineryUsageValues, previousMachineryClosing,
  recordedMachineryUsage, savedMachineryUsageUnit } from "@/lib/machinery-usage";
import { dieselSchema, emptyDatabase } from "@/lib/models";
import { FieldValidationError } from "@/lib/schema-fields";
import type { Database } from "@/lib/supabase/database.types";
import { dieselFromRow, versionedEntryFromRow } from "@/lib/supabase/operations";
import { readAllRows } from "@/lib/supabase/read-all";
import type { DefaultMetricOverride } from "@/lib/tracking-workspace";
import { flexibleTemplate, legacyFieldValues, recordDefinition, validateVersionedValues,
  type VersionedTrackingEntry } from "@/lib/versioned-tracking";
import type { MachineryDay, MachineryForm, MachineryRecord } from "../shared/contracts";
import { ApiError, dataOrThrow } from "./errors";
import { machineChoices, type FleetMachine, type MachineryMetric } from "./machine-choices";
import { fieldDefinition, readTracking, writable, type Client, type SiteContext } from "./workspace";

type DieselRow = Database["public"]["Tables"]["diesel_logs"]["Row"];
type Stored = { source: "versioned"; row: VersionedTrackingEntry } | { source: "legacy"; row: DieselRow };
const attachments = ["photo", "billPhoto"];
const automaticUsageFields = ["machineName", "status", "method", "quantity"];
const saveSchema = z.object({
  id: z.uuid(),
  revision: z.iso.datetime({ offset: true }).nullable(),
  version: z.number().int().positive(),
  values: z.record(z.string().max(100), z.string().max(2000)),
}).strict();

async function settings(client: Client, context: SiteContext, metric: MachineryMetric) {
  const { db, items } = await readTracking(client, context);
  if (!items.some(item => item.id === metric)) throw new ApiError(403, "This register is unavailable for this site.");
  return defaultMetricConfiguration(db, context.site.id, metric);
}

function versionedQuery(client: Client, context: SiteContext, metric: MachineryMetric, exact = false) {
  const query = client.from("default_tracking_entries").select("*", exact ? { count: "exact" } : {});
  return query.eq("project_id", context.site.id).eq("organization_id", context.companyId).eq("metric_id", metric);
}

function dieselQuery(client: Client, context: SiteContext, exact = false) {
  const query = client.from("diesel_logs").select("*", exact ? { count: "exact" } : {});
  return query.eq("project_id", context.site.id).eq("organization_id", context.companyId);
}

async function newDieselUsesLegacy(client: Client, context: SiteContext, config: DefaultMetricOverride, fleet: FleetMachine[]) {
  if (flexibleTemplate(config) || fleet.some(item => item.configured)) return false;
  return !dataOrThrow(await client.from("default_tracking_entries").select("id").eq("project_id", context.site.id)
    .eq("organization_id", context.companyId).eq("metric_id", "diesel").limit(1).maybeSingle());
}

async function findRecord(client: Client, context: SiteContext, metric: MachineryMetric, id: string): Promise<Stored | null> {
  const [versioned, legacy] = await Promise.all([
    versionedQuery(client, context, metric).eq("id", id).maybeSingle(),
    metric === "diesel" ? dieselQuery(client, context).eq("id", id).maybeSingle() : { data: null, error: null },
  ]);
  const row = dataOrThrow(versioned);
  const old = dataOrThrow(legacy);
  const stored: Stored | null = row ? { source: "versioned", row: versionedEntryFromRow(row) } : old ? { source: "legacy", row: old } : null;
  if (stored && context.site.earliestDay && recordDay(stored) < context.site.earliestDay) return null;
  return stored;
}

function recordDay(entry: Stored) {
  return entry.source === "versioned" ? entry.row.date : entry.row.record_date;
}

function dieselLog(row: DieselRow) {
  return { ...dieselFromRow(row), ...trackingValuesFromRow(row) };
}

function valuesOf(entry: Stored, definition: DefaultMetricOverride) {
  if (entry.source === "versioned") return entry.row.values;
  const diesel = dieselLog(entry.row);
  const values = legacyFieldValues(diesel, definition);
  values.costPerLitre = String(dieselDisplayRate(diesel) ?? "");
  return values;
}

function recordUnit(entry: Stored, metric: MachineryMetric) {
  if (entry.source === "legacy") return entry.row.meter_unit ?? "";
  return metric === MACHINERY_USAGE_METRIC ? savedMachineryUsageUnit(entry.row) : entry.row.meterUnit ??
    explicitDieselMeterUnit(entry.row.definition.parameters.find(field => field.id === "meterReading")?.unit);
}

function describe(entry: Stored, fleet: Map<string, FleetMachine>): MachineryRecord {
  const values = entry.source === "versioned" ? entry.row.values : null;
  const machine = fleet.get(entry.source === "legacy" ? entry.row.machine_id : entry.row.values.machineId);
  const identity = machineIdentity(machine, values?.machineName);
  const common = { id: entry.row.id, ...identity, type: machine?.type ?? "" };
  if (entry.source === "legacy") {
    const diesel = dieselLog(entry.row);
    return { ...common, quantity: diesel.litres, unit: "L", amount: dieselAmount(diesel) };
  }
  if (entry.row.metricId === MACHINERY_USAGE_METRIC) {
    const usage = recordedMachineryUsage(entry.row);
    return { ...common, quantity: usage?.quantity ?? null, unit: machineryUsageUnitLabel(recordUnit(entry, MACHINERY_USAGE_METRIC)),
      opening: values?.opening, closing: values?.closing, status: entry.row.values.status };
  }
  const { quantity, amount } = recordedDieselAmounts(entry.row.values);
  return { ...common, quantity, unit: entry.row.definition.parameters.find(field => field.id === "litres")?.unit ?? "", amount };
}

function writeNotice(context: SiteContext, metric: MachineryMetric, date: string, record?: Stored | null) {
  if (context.site.readOnly) return "This site is read-only. Saved records are available.";
  if (!writable(context, metric)) return "You have view-only access.";
  if (context.editIds === null) return undefined;
  return entryTimeError(record ? { date: recordDay(record) } : undefined, date, Date.now()) || undefined;
}

function editableFields(config: DefaultMetricOverride) {
  return config.parameters.filter(field => !(field.id === "date" && field.dataType === "date") &&
    !(config.id === "diesel" && attachments.includes(field.id)) &&
    !(config.id === MACHINERY_USAGE_METRIC && automaticUsageFields.includes(field.id)));
}

export async function machineryDay(client: Client, context: SiteContext, metric: MachineryMetric, date: string): Promise<MachineryDay> {
  const config = await settings(client, context, metric);
  const [fleet, versioned, legacy] = await Promise.all([
    machineChoices(client, context, metric),
    readAllRows((from, to) => versionedQuery(client, context, metric, true).eq("record_date", date).order("id").range(from, to)),
    metric === "diesel" ? readAllRows((from, to) => dieselQuery(client, context, true).eq("record_date", date).order("id").range(from, to))
      : { data: [] },
  ]);
  const machines = new Map(fleet.map(machine => [machine.id, machine]));
  const records: Stored[] = [
    ...versioned.data.map(row => ({ source: "versioned" as const, row: versionedEntryFromRow(row) })),
    ...legacy.data.map(row => ({ source: "legacy" as const, row })),
  ];
  const notice = writeNotice(context, metric, date);
  return { label: config.name, canAdd: !notice, notice,
    records: records.map(record => describe(record, machines)).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)) };
}

export async function machineryForm(client: Client, context: SiteContext, metric: MachineryMetric, date: string, id: string | null): Promise<MachineryForm> {
  const current = await settings(client, context, metric);
  if (id && !z.uuid().safeParse(id).success) throw new ApiError(404, "This record is unavailable.");
  const record = id ? await findRecord(client, context, metric, id) : null;
  if (id && (!record || recordDay(record) !== date)) throw new ApiError(404, "This record is unavailable on this date.");
  const notice = writeNotice(context, metric, date, record);
  if (!record && notice) throw new ApiError(403, notice);
  const config = record?.source === "versioned" ? record.row.definition
    : record ? recordDefinition(dieselLog(record.row), current) : current;
  const canEdit = !notice && (metric === "diesel" || !record);
  const fleet = await machineChoices(client, context, metric);
  const { fields } = fieldDefinition(config.parameters, config.version);
  const values = record ? valuesOf(record, config) : {};
  const editable = fieldDefinition(editableFields(config), config.version);
  const detailFields = fields.filter(field => !["date", "machineId", "machineName", "status"].includes(field.id) &&
    !(metric === MACHINERY_USAGE_METRIC && ["unit", "quantity"].includes(field.id)));
  const meterUnit = record ? recordUnit(record, metric) : undefined;
  return {
    id: record?.row.id ?? randomUUID(), date, revision: record?.source === "versioned" ? record.row.updatedAt : record?.row.updated_at ?? null,
    definition: editable, allowDateChange: fields.some(field => field.id === "date" && field.dataType === "date") &&
      (!record || metric === "diesel" && context.editIds === null),
    minimumDay: context.editIds === null ? context.site.earliestDay
      : [context.site.earliestDay ?? "", earliestEntryDay(Date.now())].sort().at(-1)!,
    machineField: fields.some(field => field.id === "machineId" && field.dataType === "text"),
    legacyDiesel: metric === "diesel" ? record ? record.source === "legacy" : await newDieselUsesLegacy(client, context, current, fleet)
      : undefined,
    machines: canEdit ? fleet.filter(machine => machine.status === "Active" && (record?.source !== "legacy" || !machine.configured))
      .map(({ id, name, type, meterUnit }) => ({ id, name, type, meterUnit })) : [],
    values: Object.fromEntries(editable.fields.map(field => [field.id, values[field.id] ?? ""])),
    canEdit, notice, savedUnit: meterUnit,
    record: record ? describe(record, new Map(fleet.map(machine => [machine.id, machine]))) : undefined,
    details: detailFields.flatMap(field => {
      const value = values[field.id];
      if (!value?.trim()) return [];
      if (attachments.includes(field.id) && metric === "diesel") return [{ field, value: "Attached · view on website" }];
      const unit = ["meterReading", "opening", "closing"].includes(field.id) ? machineryUsageUnitLabel(meterUnit ?? "") : field.unit;
      return [{ field: { ...field, unit }, value }];
    }),
  };
}

export async function previousClosing(client: Client, context: SiteContext, date: string, machineId: string | null, unit: string | null) {
  await settings(client, context, MACHINERY_USAGE_METRIC);
  if (!machineId || !z.uuid().safeParse(machineId).success || unit !== "Hours" && unit !== "Kilometres") {
    throw new ApiError(400, "Select a machine and meter unit.");
  }
  const project = context.site;
  const { data } = await readAllRows((from, to) => {
    const query = versionedQuery(client, context, MACHINERY_USAGE_METRIC, true).lt("record_date", date)
      .eq("field_values->>machineId", machineId).eq("field_values->>status", "Used").eq("field_values->>method", "Meter readings");
    return (project.earliestDay ? query.gte("record_date", project.earliestDay) : query).order("id").range(from, to);
  });
  const db = emptyDatabase();
  db.defaultTrackingEntries = data.map(versionedEntryFromRow);
  return previousMachineryClosing(db, project.id, machineId, date, unit);
}

function usageUnit(unit: string | undefined) {
  return unit === "Hours" || unit === "Kilometres" ? unit : "";
}

function saveError(error: { code?: string; message?: string }): never {
  const windowMessage = entryRuleMessage(error.message);
  if (windowMessage || error.code === "42501") throw new ApiError(403, windowMessage ?? "You don’t have permission to save this record.");
  if (error.code === "23505") throw new ApiError(409, "A matching record already exists. Open the register to review it.");
  if (error.code === "23503") throw new ApiError(409, "The selected machine is no longer available for this entry.");
  if (error.code === "23514" && error.message) throw new ApiError(400, error.message);
  throw error;
}

export async function saveMachinery(client: Client, context: SiteContext, metric: MachineryMetric, date: string, body: unknown) {
  const input = saveSchema.safeParse(body);
  if (!input.success) throw new ApiError(400, "Review the entry and try again.");
  const { id, revision, version } = input.data;
  const current = await settings(client, context, metric);
  const saved = await findRecord(client, context, metric, id);
  if (revision && (!saved || metric !== "diesel")) throw new ApiError(404, "This record is unavailable for correction.");
  const notice = writeNotice(context, metric, date, saved);
  if (notice) throw new ApiError(403, notice);
  const config = saved?.source === "versioned" ? saved.row.definition
    : saved ? recordDefinition(dieselLog(saved.row), current) : current;
  const staleForm = "The form changed while it was open. Reopen the entry to load the latest values.";
  if (version !== (config.version ?? 1)) throw new ApiError(409, staleForm);

  const editable = editableFields(config);
  if (Object.keys(input.data.values).some(id => !editable.some(field => field.id === id))) {
    throw new ApiError(400, "This entry contains a field the form cannot edit.");
  }
  const savedValues = saved ? valuesOf(saved, config) : {};
  const values = { ...savedValues, ...input.data.values };
  const hasDate = config.parameters.some(field => field.id === "date" && field.dataType === "date");
  if (hasDate) values.date = date;
  else if (date !== (saved ? recordDay(saved) : businessDay())) throw new ApiError(400, "This form uses its original record date.", "date");
  const fleet = await machineChoices(client, context, metric);
  const machine = fleet.find(item => item.id === values.machineId);
  const keepingMachine = Boolean(saved && values.machineId === savedValues.machineId);
  if (config.parameters.some(field => field.id === "machineId" && field.dataType === "text") &&
      !keepingMachine && machine?.status !== "Active") {
    throw new ApiError(400, "Choose an active machine on this site.", "machineId");
  }

  const legacy = metric === "diesel" && (saved ? saved.source === "legacy" : await newDieselUsesLegacy(client, context, current, fleet));
  const oldDiesel = saved?.source === "legacy" ? dieselLog(saved.row) : undefined;
  const oldUnit = saved ? recordUnit(saved, metric) : undefined;
  const meterUnit = metric === "diesel" ? dieselEntryMeterUnit(
    machine, config.parameters.find(field => field.id === "meterReading")?.unit ?? "", values.machineId,
    saved ? { machineId: savedValues.machineId, meterUnit: oldUnit } : undefined,
  ) : undefined;

  if (metric === MACHINERY_USAGE_METRIC) {
    Object.assign(values, machineryUsageValues({
      machineId: values.machineId, machineName: savedValues.machineName || machine?.name || "",
      status: "Used", method: "Meter readings", unit: usageUnit(oldUnit ?? (machine?.meterUnit || values.unit)),
      configuredUnit: usageUnit(keepingMachine ? oldUnit : machine?.meterUnit),
      opening: values.opening ?? "", closing: values.closing ?? "", quantity: "", remarks: values.remarks ?? "",
    }, date));
  }

  let legacyPayload: Database["public"]["Tables"]["diesel_logs"]["Update"] | undefined;
  if (legacy) {
    if (!keepingMachine && machine?.configured) throw new ApiError(400, "Choose a machine supported by this saved form.", "machineId");
    const core = coreParameters("diesel");
    validateVersionedValues({ ...config, parameters: core }, Object.fromEntries(core.map(field => [field.id, values[field.id] ?? ""])));
    const extras = Object.fromEntries(defaultExtraParameters(config).map(field => [field.id, values[field.id] ?? ""]));
    validateDefaultValues(config, extras, !saved);
    const litres = Number(values.litres), rate = Number(values.costPerLitre);
    const unchangedPrice = oldDiesel && litres === oldDiesel.litres && rate === dieselDisplayRate(oldDiesel);
    const candidate = dieselSchema.safeParse({ ...oldDiesel, id, projectId: context.site.id, date,
      createdAt: oldDiesel?.createdAt ?? new Date().toISOString(), updatedAt: new Date().toISOString(),
      machineId: values.machineId, litres, costPerLitre: rate, meterReading: Number(values.meterReading), meterUnit,
      amount: unchangedPrice ? oldDiesel.amount : calculatedDieselAmount(litres, rate),
      notes: values.notes, photo: oldDiesel?.photo ?? "", billPhoto: oldDiesel?.billPhoto ?? "",
    });
    if (!candidate.success) {
      const issue = candidate.error.issues[0];
      throw new ApiError(400, issue.message, String(issue.path[0]));
    }
    const entry = candidate.data;
    if (!unchangedPrice && entry.amount == null) throw new ApiError(400, "Enter valid litres and rate.", "costPerLitre");
    legacyPayload = {
      machine_id: entry.machineId, record_date: date, litres: entry.litres, cost_per_litre: entry.costPerLitre,
      total_amount: entry.amount, meter_reading: entry.meterReading, meter_unit: meterUnit || null,
      notes: entry.notes || null, tracking_values: extras,
    };
  } else {
    validateVersionedValues(config, values);
  }

  function matches(record: Stored | null) {
    if (!record || recordDay(record) !== date) return false;
    if (record.source === "versioned") return !legacy && record.row.meterUnit === (meterUnit || undefined) &&
      Object.keys(values).length === Object.keys(record.row.values).length &&
      Object.entries(values).every(([key, value]) => value === record.row.values[key]);
    return legacyPayload && Object.entries(legacyPayload).every(([key, value]) => {
      const stored = record.row[key as keyof DieselRow];
      if (key === "tracking_values") {
        const metadata = trackingValuesFromRow(record.row);
        const extras = "trackingValues" in metadata ? metadata.trackingValues : {};
        return Object.entries(value as Record<string, string>).every(([key, value]) => value === (extras[key] ?? ""));
      }
      return ["litres", "cost_per_litre", "meter_reading"].includes(key) && typeof value === "number"
        ? stored === Number(value.toFixed(6)) : stored === value;
    });
  }
  if (matches(saved)) return { id, date };
  if (saved && (!revision || revision !== (saved.source === "legacy" ? saved.row.updated_at : saved.row.updatedAt))) {
    throw new ApiError(409, staleForm);
  }
  const ownership = { id, organization_id: context.companyId, project_id: context.site.id };
  const table = client.from("default_tracking_entries");
  const diesel = client.from("diesel_logs");
  const payload = { field_values: values, record_date: date, meter_unit: meterUnit || null };
  const write = legacyPayload ? revision
    ? diesel.update(legacyPayload).match(ownership).eq("updated_at", revision)
    : diesel.insert({ ...ownership, ...legacyPayload, machine_id: values.machineId, record_date: date,
      litres: Number(values.litres), cost_per_litre: Number(values.costPerLitre), meter_reading: Number(values.meterReading), meter_photo: "" })
    : revision
      ? table.update(payload).match(ownership).eq("metric_id", metric).eq("updated_at", revision)
      : table.insert({ ...ownership, ...payload, metric_id: metric, definition: config });
  const result = await write.select("id,record_date").maybeSingle();
  if (result.data) return { id, date: result.data.record_date };
  // A timeout or a concurrent retry may follow a successful write. Only
  // acknowledge the same payload, and never turn an insert into an update.
  if (matches(await findRecord(client, context, metric, id))) return { id, date };
  if (result.error) saveError(result.error);
  throw new ApiError(409, staleForm);
}

export function machineryValidationError(error: unknown) {
  if (error instanceof FieldValidationError) return new ApiError(400, error.message, error.fieldId);
  return error;
}
