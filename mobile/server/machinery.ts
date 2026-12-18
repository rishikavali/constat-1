import { createHash, randomUUID } from "node:crypto";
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
import type { Database } from "@/lib/supabase/database.types";
import { dieselFromRow, versionedEntryFromRow } from "@/lib/supabase/operations";
import { readAllRows } from "@/lib/supabase/read-all";
import type { DefaultMetricOverride } from "@/lib/tracking-workspace";
import { flexibleTemplate, legacyFieldValues, recordDefinition, validateVersionedValues,
  type VersionedTrackingEntry } from "@/lib/versioned-tracking";
import type { DieselPhotoSlot, MachineryDay, MachineryForm, MachineryPhotoSlot, MachineryRecord } from "../shared/contracts";
import { ApiError, dataOrThrow } from "./errors";
import { historyPage, historyRows, type HistoryRequest } from "./history";
import { attachmentInput, attachmentMetadata, deleteUnreferencedAttachments, prepareAttachments, readPrivateAttachment,
  uploadAttachments, type PrivateAttachment } from "./recording-media";
import { machineChoices, type FleetMachine, type MachineryMetric } from "./machine-choices";
import { fieldDefinition, readTracking, writable, type Client, type SiteContext } from "./workspace";
import { meterPhotoLabels, meterPhotoSlots, type MeterPhotos } from "../../shared/machinery-meter-photos";
import { dieselStorageNumber } from "../../shared/machinery-calculations";

type DieselRow = Database["public"]["Tables"]["diesel_logs"]["Row"];
type Stored = ({ source: "versioned"; row: VersionedTrackingEntry } | { source: "legacy"; row: DieselRow }) & { revision: string };
const dieselPhotoSlots = ["photo", "billPhoto"] as const;
const photoLabel = { photo: "Meter photo", billPhoto: "Diesel bill photo", ...meterPhotoLabels };
const isPhoto = (id: string): id is DieselPhotoSlot => dieselPhotoSlots.some(field => field === id);
function usageInput(record: Stored | null) {
  if (record?.source !== "versioned") return "meter" as const;
  if (record.row.values.status !== "Used") return "none" as const;
  return record.row.values.method === "Direct entry" ? "direct" as const : "meter" as const;
}
const saveSchema = z.object({
  id: z.uuid(),
  revision: z.iso.datetime({ offset: true }).nullable(),
  version: z.number().int().positive(),
  values: z.record(z.string().max(100), z.string().max(2000)),
  attachments: z.array(attachmentInput.extend({ slot: z.enum([...dieselPhotoSlots, ...meterPhotoSlots]) })).max(2).optional(),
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
  const stored: Stored | null = row ? { source: "versioned", row: versionedEntryFromRow(row), revision: row.updated_at }
    : old ? { source: "legacy", row: old, revision: old.updated_at } : null;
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
  const common = { id: entry.row.id, date: recordDay(entry), ...identity, type: machine?.type ?? "" };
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

function editableFields(config: DefaultMetricOverride, record: Stored | null) {
  const input = usageInput(record);
  return config.parameters.filter(field => {
    if (field.id === "date" && field.dataType === "date") return false;
    if (config.id === "diesel") return !isPhoto(field.id) || field.dataType !== "text";
    if (config.id !== MACHINERY_USAGE_METRIC) return true;
    return !["machineName", "status", "method"].includes(field.id) &&
      (field.id !== "quantity" || input === "direct") &&
      (!["opening", "closing"].includes(field.id) || input === "meter") &&
      (field.id !== "unit" || input !== "none");
  });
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
    ...versioned.data.map(row => ({ source: "versioned" as const, row: versionedEntryFromRow(row), revision: row.updated_at })),
    ...legacy.data.map(row => ({ source: "legacy" as const, row, revision: row.updated_at })),
  ];
  const notice = writeNotice(context, metric, date);
  return { label: config.name, canAdd: !notice, notice,
    records: records.map(record => describe(record, machines)).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)) };
}

export async function machineryHistory(client: Client, context: SiteContext, metric: MachineryMetric,
  request: HistoryRequest): Promise<MachineryDay> {
  const [config, fleet] = await Promise.all([settings(client, context, metric), machineChoices(client, context, metric)]);
  const machines = new Map(fleet.map(machine => [machine.id, machine]));
  const page = await historyPage<Stored & { storedAt: string }, MachineryRecord>(request, async window => {
    const [versioned, legacy] = await Promise.all([
      historyRows(versionedQuery(client, context, metric), window),
      metric === "diesel" ? historyRows(dieselQuery(client, context), window) : [],
    ]);
    return [
      ...versioned.map(row => ({ source: "versioned" as const, row: versionedEntryFromRow(row), revision: row.updated_at, storedAt: row.created_at })),
      ...legacy.map(row => ({ source: "legacy" as const, row, revision: row.updated_at, storedAt: row.created_at })),
    ];
  }, entry => ({ date: recordDay(entry), createdAt: entry.storedAt, id: entry.row.id }), entry => describe(entry, machines), row =>
    [row.date, row.name, row.recordedName, row.type, row.unit, row.status, row.opening, row.closing,
      row.quantity?.toString(), row.amount?.toString()]);
  const notice = writeNotice(context, metric, request.recordDay);
  return { ...page, label: config.name, canAdd: !notice, notice };
}

function availablePhotoSlots(metric: MachineryMetric, config: DefaultMetricOverride, record: Stored | null): MachineryPhotoSlot[] {
  return metric === "diesel" ? dieselPhotoSlots.filter(slot => config.parameters.some(field => field.id === slot && field.dataType === "text"))
    : usageInput(record) === "meter" ? meterPhotoSlots : [];
}

function savedPhotos(metric: MachineryMetric, config: DefaultMetricOverride, record: Stored | null): PrivateAttachment[] {
  if (!record) return [];
  const paths = metric === "diesel" ? valuesOf(record, config) : record.source === "versioned" ? record.row.meterPhotos : undefined;
  return availablePhotoSlots(metric, config, record).flatMap(slot => {
    const path = (paths as Record<string, string> | undefined)?.[slot];
    if (!path) return [];
    const digest = createHash("sha256").update(slot).update(path).digest("hex").slice(0, 32);
    const id = [digest.slice(0, 8), digest.slice(8, 12), "4" + digest.slice(13, 16), "a" + digest.slice(17, 20), digest.slice(20)].join("-");
    return [{ id, caption: photoLabel[slot], slot, path, mime: "image/jpeg" }];
  });
}

export async function machineryMedia(client: Client, context: SiteContext, metric: MachineryMetric, date: string, recordId: string | null, id: string | null) {
  const current = await settings(client, context, metric);
  const record = recordId && z.uuid().safeParse(recordId).success ? await findRecord(client, context, metric, recordId) : null;
  if (!record || recordDay(record) !== date) throw new ApiError(404, "This record is unavailable on this date.");
  const config = record.source === "versioned" ? record.row.definition : recordDefinition(dieselLog(record.row), current);
  const attachment = savedPhotos(metric, config, record).find(photo => photo.id === id);
  if (!attachment) throw new ApiError(404, "This attachment is unavailable.");
  return readPrivateAttachment(client, context, metric === "diesel" ? "diesel" : "machinery-usage", record.row.id, attachment);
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
  const canEdit = !notice;
  const fleet = await machineChoices(client, context, metric);
  const { fields } = fieldDefinition(config.parameters, config.version);
  const values = record ? valuesOf(record, config) : {};
  const editable = fieldDefinition(editableFields(config, record), config.version);
  const detailFields = fields.filter(field => !["date", "machineId", "machineName", "status"].includes(field.id) &&
    !(metric === MACHINERY_USAGE_METRIC && ["unit", "quantity"].includes(field.id)));
  const meterUnit = record ? recordUnit(record, metric) : undefined;
  const comparableUnit = usageUnit(meterUnit);
  const previous = metric === MACHINERY_USAGE_METRIC && record && usageInput(record) === "meter" && comparableUnit
    ? await findPreviousClosing(client, context, date, values.machineId, comparableUnit).catch(() => null) : undefined;
  return {
    id: record?.row.id ?? randomUUID(), date, revision: record?.revision ?? null,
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
    ...(metric === MACHINERY_USAGE_METRIC ? { usageInput: usageInput(record), previousClosing: previous } : {}),
    photoSlots: availablePhotoSlots(metric, config, record).map(id => ({ id, label: photoLabel[id], required: false })),
    attachments: attachmentMetadata(savedPhotos(metric, config, record)),
    record: record ? describe(record, new Map(fleet.map(machine => [machine.id, machine]))) : undefined,
    details: detailFields.flatMap(field => {
      const value = values[field.id];
      if (!value?.trim()) return [];
      if (isPhoto(field.id) && field.dataType === "text" && metric === "diesel") return [];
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
  return findPreviousClosing(client, context, date, machineId, unit);
}

async function findPreviousClosing(client: Client, context: SiteContext, date: string, machineId: string, unit: string) {
  const project = context.site;
  const { data } = await readAllRows((from, to) => {
    const query = versionedQuery(client, context, MACHINERY_USAGE_METRIC, true).lt("record_date", date)
      .eq("field_values->>machineId", machineId);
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

export async function saveMachinery(client: Client, context: SiteContext, metric: MachineryMetric, date: string, body: unknown, actorId: string) {
  const input = saveSchema.safeParse(body);
  if (!input.success) throw new ApiError(400, "Review the entry and try again.");
  const { id, revision, version } = input.data;
  const current = await settings(client, context, metric);
  const saved = await findRecord(client, context, metric, id);
  if (revision && !saved) throw new ApiError(404, "This record is unavailable for correction.");
  const notice = writeNotice(context, metric, date, saved);
  if (notice) throw new ApiError(403, notice);
  const config = saved?.source === "versioned" ? saved.row.definition
    : saved ? recordDefinition(dieselLog(saved.row), current) : current;
  const staleForm = "The form changed while it was open. Reopen the entry to load the latest values.";
  if (version !== (config.version ?? 1)) throw new ApiError(409, staleForm);

  const editable = editableFields(config, saved);
  if (Object.keys(input.data.values).some(id => !editable.some(field => field.id === id))) {
    throw new ApiError(400, "This entry contains a field the form cannot edit.");
  }
  const savedValues = saved ? valuesOf(saved, config) : {};
  const values = { ...savedValues, ...input.data.values };
  const submitted = input.data.attachments;
  const prior = savedPhotos(metric, config, saved);
  const slots = availablePhotoSlots(metric, config, saved);
  const scope = metric === "diesel" ? "diesel" : "machinery-usage";
  if (submitted && (submitted.some(item => !slots.includes(item.slot)) ||
    new Set(submitted.map(item => item.slot)).size !== submitted.length)) {
    throw new ApiError(400, "Review the selected meter photos.", "attachments");
  }
  const photos = await Promise.all(slots.map(async slot => {
    try {
      const existing = prior.filter(item => item.slot === slot);
      const selected = submitted?.filter(item => item.slot === slot);
      return { slot, ...await prepareAttachments(context, id, scope, existing, selected, actorId) };
    } catch (error) {
      if (error instanceof ApiError) throw new ApiError(error.status, error.message, slot);
      throw error;
    }
  }));
  if (metric === "diesel") for (const photo of photos) {
    if (config.parameters.some(field => field.id === photo.slot && field.dataType === "text") && (submitted || values[photo.slot]))
      values[photo.slot] = photo.attachments[0]?.path ?? "";
  }
  const meterPhotos: MeterPhotos | undefined = metric === MACHINERY_USAGE_METRIC && submitted
    ? Object.fromEntries(photos.flatMap(photo => photo.attachments.map(item => [photo.slot, item.path]))) : undefined;
  const hasDate = config.parameters.some(field => field.id === "date" && field.dataType === "date");
  if (hasDate) values.date = date;
  else if (date !== (saved ? recordDay(saved) : businessDay())) throw new ApiError(400, "This form uses its original record date.", "date");
  const fleet = await machineChoices(client, context, metric);
  const machine = fleet.find(item => item.id === values.machineId);
  const keepingMachine = Boolean(saved && values.machineId === savedValues.machineId);
  if (metric === MACHINERY_USAGE_METRIC && saved && (!keepingMachine || recordDay(saved) !== date)) {
    throw new ApiError(400, "Saved usage keeps its original machine and date.", keepingMachine ? "date" : "machineId");
  }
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
    const input = usageInput(saved);
    if (input === "none") values.remarks = (values.remarks ?? "").trim();
    else {
      if (saved && !usageUnit(oldUnit)) throw new ApiError(409, "This historical entry has no recognised recorded meter unit.", "unit");
      Object.assign(values, machineryUsageValues({
        machineId: values.machineId, machineName: savedValues.machineName || machine?.name || "",
        status: "Used", method: input === "direct" ? "Direct entry" : "Meter readings",
        unit: usageUnit(keepingMachine ? oldUnit : machine?.meterUnit || values.unit),
        configuredUnit: usageUnit(keepingMachine ? oldUnit : machine?.meterUnit),
        opening: values.opening ?? "", closing: values.closing ?? "", quantity: values.quantity ?? "", remarks: values.remarks ?? "",
      }, date));
    }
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
      notes: values.notes, photo: values.photo ?? "", billPhoto: values.billPhoto ?? "",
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
      notes: entry.notes || null, tracking_values: extras, meter_photo: entry.photo, bill_photo: entry.billPhoto || null,
    };
  } else {
    validateVersionedValues(config, values);
  }

  function matches(record: Stored | null) {
    if (!record || recordDay(record) !== date) return false;
    if (record.source === "versioned") return !legacy && record.row.meterUnit === (meterUnit || undefined) &&
      (!meterPhotos || meterPhotoSlots.every(slot => record.row.meterPhotos?.[slot] === meterPhotos[slot])) &&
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
        ? stored === dieselStorageNumber(value) : stored === value;
    });
  }
  if (matches(saved)) return { id, date };
  if (saved && (!revision || revision !== saved.revision)) {
    throw new ApiError(409, staleForm);
  }
  const ownership = { id, organization_id: context.companyId, project_id: context.site.id };
  const table = client.from("default_tracking_entries");
  const diesel = client.from("diesel_logs");
  const payload = { field_values: values, record_date: date, meter_unit: meterUnit || null,
    ...(meterPhotos && { meter_photos: meterPhotos }) };
  const uploaded: string[] = [];
  const attachmentsToSave = photos.flatMap(photo => photo.attachments);
  const oldPaths = prior.filter(item => !attachmentsToSave.some(next => next.path === item.path)).map(item => item.path);
  try {
    if (submitted) await uploadAttachments(client, scope, photos.flatMap(photo => photo.uploads), uploaded);
    const write = legacyPayload ? revision
      ? diesel.update(legacyPayload).match(ownership).eq("updated_at", revision)
      : diesel.insert({ ...ownership, ...legacyPayload, machine_id: values.machineId, record_date: date,
        litres: Number(values.litres), cost_per_litre: Number(values.costPerLitre), meter_reading: Number(values.meterReading), meter_photo: legacyPayload.meter_photo ?? "" })
      : revision
        ? table.update(payload).match(ownership).eq("metric_id", metric).eq("updated_at", revision)
        : table.insert({ ...ownership, ...payload, metric_id: metric, definition: config });
    const result = await write.select("id,record_date").maybeSingle();
    if (result.data) {
      if (submitted) await deleteUnreferencedAttachments(client, scope, oldPaths);
      return { id, date: result.data.record_date };
    }
    // A timeout or a concurrent retry may follow a successful write. Only
    // acknowledge the same payload, and never turn an insert into an update.
    if (matches(await findRecord(client, context, metric, id))) {
      if (submitted) await deleteUnreferencedAttachments(client, scope, oldPaths);
      return { id, date };
    }
    if (result.error) saveError(result.error);
    throw new ApiError(409, staleForm);
  } catch (error) {
    await deleteUnreferencedAttachments(client, scope, uploaded);
    throw error;
  }
}
