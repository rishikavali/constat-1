import { randomUUID } from "node:crypto";
import { z } from "zod";
import { labourZonesSchema } from "../../shared/labour-zones-schema";
import { earliestEntryDay, entryRuleMessage } from "@/lib/entry-edit-window";
import { flexibleTemplate, usesDailyLabourCount } from "@/lib/versioned-tracking";
import { workItemUnit, WORK_QUANTITY } from "@/lib/work-sheet";
import type { EntryForm, RecordsDay } from "../shared/contracts";
import { ApiError, dataOrThrow } from "./errors";
import { historyPage, type HistoryRequest } from "./history";
import { defaultSnapshot, newStoredKind, recordingScope, storedRecords, storedWorkItems, type RecordingScope, type Stored } from "./recording-data";
import { entryFields, hasMaterialMovement, isWork, listRow, recordDetails, registerColumns, recordingChoices, recordValues } from "./recording-fields";
import { attachmentInput, attachmentMetadata, deleteUnreferencedAttachments, prepareAttachments, readAttachment,
  savedAttachments, uploadAttachments } from "./recording-media";
import { attachmentMode, materialStock, prepareRecord, recordingNotice, validateStock, writeRecord } from "./recording-write";
import type { Client, SiteContext } from "./workspace";

const bodySchema = z.object({
  id: z.uuid(),
  revision: z.iso.datetime({ offset: true }).nullable(),
  version: z.number().int().positive(),
  values: z.record(z.string().max(100), z.string().max(2000)),
  attachments: z.array(attachmentInput).max(8).optional(),
  labourZones: labourZonesSchema.optional(),
}).strict();

async function currentRecord(client: Client, context: SiteContext, metric: string, id: string) {
  const [record] = await storedRecords(client, context, metric, { id });
  if (record && context.site.earliestDay && record.row.date < context.site.earliestDay) return undefined;
  return record;
}

function recordLabourZones(record?: Stored) {
  return record?.kind === "labour" || record?.kind === "versioned" ? record.row.labourZones : undefined;
}

async function configuredAttendance(client: Client, context: SiteContext, scope: RecordingScope) {
  return flexibleTemplate(scope.config!) || !!dataOrThrow(await client.from("default_tracking_entries").select("id")
    .eq("organization_id", context.companyId).eq("project_id", context.site.id).eq("metric_id", "attendance").limit(1).maybeSingle());
}

async function entryNotice(client: Client, context: SiteContext, scope: RecordingScope, date: string, record?: Stored) {
  return scope.metric === "work-log" ? "Earlier work records can be reviewed here."
    : scope.definition?.status === "Inactive" ? "This tracking area is inactive. Saved records are available."
    : recordingNotice(scope.access, scope.metric, date, record) ??
    (scope.metric === "attendance" && !record && !await configuredAttendance(client, context, scope) ?
      "Use Daily Attendance to mark the site roster." : undefined);
}

export async function recordsDay(client: Client, context: SiteContext, metric: string | null, date: string): Promise<RecordsDay> {
  const scope = await recordingScope(client, context, metric);
  if (scope.metric === "work-log") {
    const [earlier, records] = await Promise.all([
      scope.item ? storedRecords(client, context, scope.metric, { day: date }) : [],
      storedWorkItems(client, context, scope.workItems.map(item => item.definition.id), { day: date }),
    ]);
    const byItem = new Map<string, typeof records>();
    for (const record of records) {
      const id = record.row.definitionId;
      const rows = byItem.get(id) ?? [];
      rows.push(record);
      byItem.set(id, rows);
    }
    const work = scope.workItems.map(item => {
      const workScope = { ...scope, metric: item.id, label: item.label, definition: item.definition, config: undefined };
      return { id: item.id, label: item.label, detail: workItemUnit(item.definition),
        records: (byItem.get(item.definition.id) ?? []).map(row => listRow(workScope, row)),
        notice: recordingNotice(scope.access, item.id, date) };
    });
    const workItems = work.filter(item => !item.notice).map(({ id, label, detail }) => ({ id, label, detail }));
    return {
      label: scope.label, columns: registerColumns(scope), canAdd: workItems.length > 0, workItems, notice: workItems.length ? undefined : work[0]?.notice,
      records: [...work.flatMap(item => item.records), ...earlier.map(row => listRow(scope, row))],
    };
  }
  const [rows, choices, notice] = await Promise.all([
    storedRecords(client, context, scope.metric, { day: date }),
    recordingChoices(client, context, scope),
    entryNotice(client, context, scope, date),
  ]);
  const materialMovements = hasMaterialMovement(scope);
  return {
    label: scope.label, description: scope.definition?.description || scope.config?.description, columns: registerColumns(scope),
    serial: !materialMovements && scope.metric !== "issues", materialMovements,
    records: rows.sort((a, b) => b.row.createdAt.localeCompare(a.row.createdAt) || a.row.id.localeCompare(b.row.id))
      .map(row => listRow(scope, row, choices)),
    canAdd: !notice && !(["daily-work-notes", "labour"].includes(scope.metric) && rows.length > 0), notice,
  };
}

export async function recordsHistory(client: Client, context: SiteContext, metric: string | null,
  request: HistoryRequest, itemId: string | null): Promise<RecordsDay> {
  const scope = await recordingScope(client, context, metric);
  const { recordDay } = request;
  const identify = (record: Stored) => ({
    id: record.row.id, date: record.row.date, createdAt: record.storedAt ?? record.row.createdAt,
  });
  const searchFields = (row: ReturnType<typeof listRow>) => [row.title, row.date, row.detail, row.note, row.value, ...Object.values(row.cells)];
  if (scope.metric === "work-log") {
    const byId = new Map(scope.workItems.map(item => [item.definition.id, { ...scope,
      metric: item.id, label: item.label, definition: item.definition, config: undefined }]));
    const selected = itemId ? scope.workItems.find(item => item.id === itemId) : undefined;
    const definitions = selected ? [selected.definition.id] : itemId ? [] : [...byId.keys()];
    const workItems = scope.workItems.filter(item => !recordingNotice(scope.access, item.id, recordDay))
      .map(item => ({ id: item.id, label: item.label, detail: workItemUnit(item.definition) }));
    const page = await historyPage(request, async history => {
      const [work, earlier] = await Promise.all([
        storedWorkItems(client, context, definitions, { history }),
        scope.item && !itemId ? storedRecords(client, context, scope.metric, { history }) : [],
      ]);
      return [...work, ...earlier];
    }, identify, record => listRow(record.kind === "custom" ? byId.get(record.row.definitionId)! : scope, record), searchFields);
    return { ...page, label: scope.label, columns: registerColumns(scope), canAdd: workItems.length > 0, workItems,
      notice: !workItems.length ? recordingNotice(scope.access, scope.workItems[0]?.id ?? scope.metric, recordDay) : undefined };
  }

  const [choices, notice] = await Promise.all([
    recordingChoices(client, context, scope),
    // Standard attendance starts in its existing atomic day editor.
    scope.metric === "attendance" ? recordingNotice(scope.access, scope.metric, recordDay) : entryNotice(client, context, scope, recordDay),
  ]);
  const [page, singleEntrySaved] = await Promise.all([
    historyPage(request, history => storedRecords(client, context, scope.metric, { history }), identify,
      record => listRow(scope, record, choices), searchFields),
    !notice && ["daily-work-notes", "labour"].includes(scope.metric)
      ? storedRecords(client, context, scope.metric, { day: recordDay }).then(rows => rows.length > 0)
      : false,
  ]);
  return { ...page, label: scope.label, description: scope.definition?.description || scope.config?.description,
    columns: registerColumns(scope), materialMovements: hasMaterialMovement(scope),
    canAdd: !notice && !singleEntrySaved && (scope.metric !== "attendance" || !!choices?.active.size), notice };
}

export async function recordingForm(client: Client, context: SiteContext, metric: string | null, date: string, id: string | null,
  includeWorkValues = true): Promise<EntryForm> {
  const scope = await recordingScope(client, context, metric);
  if (id && !z.uuid().safeParse(id).success) throw new ApiError(404, "This record is unavailable.");
  if (scope.metric === "work-log" && !scope.item) throw new ApiError(403, "This register is unavailable for this site.");
  const record = id ? await currentRecord(client, context, scope.metric, id) : undefined;
  if (id && (!record || record.row.date !== date)) throw new ApiError(404, "This record is unavailable on this date.");
  const notice = await entryNotice(client, context, scope, date, record);
  if (!record && notice) throw new ApiError(403, notice);
  const kind = record?.kind ?? await newStoredKind(client, context, scope);
  const references = await recordingChoices(client, context, scope);
  const definition = entryFields(scope, kind, record, references);
  const values = recordValues(scope, record);
  const mode = attachmentMode(scope.metric, kind);
  const form: EntryForm = {
    id: record?.row.id ?? randomUUID(), date, revision: record?.revision ?? null, label: scope.label,
    canEdit: !notice, notice,
    allowDateChange: (!record || context.editIds === null && scope.metric !== "stores" && record.kind !== "attendance") &&
      (kind !== "versioned" || !!defaultSnapshot(scope, record).parameters.find(field => field.id === "date" && field.dataType === "date")),
    minimumDay: context.editIds === null ? context.site.earliestDay : [context.site.earliestDay ?? "", earliestEntryDay(Date.now())].sort().at(-1)!,
    definition, values: scope.metric === "work-log" ? {} : Object.fromEntries(definition.fields.map(field => [field.id, values[field.id] ?? ""])),
    details: record ? recordDetails(scope, record, references) : [],
    attachments: attachmentMetadata(savedAttachments(record)),
    ...(scope.metric === "labour" && usesDailyLabourCount(defaultSnapshot(scope, record)) && {
      labourZones: recordLabourZones(record) ?? null,
    }),
    attachmentMode: mode === "accounts" ? "bill" : mode === "diary" ? "photos" : undefined,
  };
  if (form.canEdit && hasMaterialMovement(scope, record)) {
    const unit = definition.fields.find(field => field.id === "quantity" && field.dataType === "number")?.unit;
    if (unit) form.stock = { unit, available: (await materialStock(client, context, scope, unit, record?.row.id)).available };
  }
  if (includeWorkValues && context.viewWorkValues && isWork(scope) && record?.kind === "custom" && values[WORK_QUANTITY]?.trim()) {
    const unit = record.row.definition ? workItemUnit(record.row.definition) : "";
    const quantity = Number(values[WORK_QUANTITY]);
    if (unit && Number.isFinite(quantity)) {
      const latest = dataOrThrow(await client.from("work_item_rate_events").select("rate").eq("definition_id", record.row.definitionId)
        .eq("organization_id", context.companyId).eq("project_id", context.site.id).eq("unit", unit)
        .order("effective_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle());
      if (latest) form.individualValue = { rate: latest.rate, value: latest.rate * quantity, unit };
    }
  }
  return form;
}

function sameEntry(scope: RecordingScope, expected: Stored, actual: Stored | undefined) {
  if (!actual || expected.kind !== actual.kind || expected.row.date !== actual.row.date) return false;
  const a = recordValues(scope, expected), b = recordValues(scope, actual);
  const fields = entryFields(scope, expected.kind, actual).fields;
  const precision = expected.kind === "account" || expected.kind === "material" ? 6 : 0;
  const same = fields.every(field => {
    if (precision && field.dataType === "number" && ["amount", "quantity"].includes(field.id) &&
        a[field.id]?.trim() && b[field.id]?.trim()) {
      return Number(a[field.id]).toFixed(precision) === Number(b[field.id]).toFixed(precision);
    }
    return (a[field.id] ?? "") === (b[field.id] ?? "");
  });
  const attachments = (record: Stored) => savedAttachments(record).map(photo => [photo.path, photo.caption]);
  return same && JSON.stringify(recordLabourZones(expected)) === JSON.stringify(recordLabourZones(actual)) &&
    JSON.stringify(attachments(expected)) === JSON.stringify(attachments(actual));
}

function failure(error: unknown): never {
  const reason = error as { code?: string; message?: string };
  const restricted = entryRuleMessage(reason?.message);
  if (restricted || reason?.code === "42501") throw new ApiError(403, restricted ?? "You don’t have permission to save this record.");
  if (reason?.code === "23505" || reason?.code === "PGRST116") throw new ApiError(409, "A matching or newer record exists. Reopen the register to review it.");
  if (reason?.code === "23503") throw new ApiError(409, "A selected item is no longer available. Reopen the form.");
  if (reason?.code === "23514" && reason.message) throw new ApiError(400, reason.message,
    /stock/i.test(reason.message) ? "quantity" : undefined);
  throw error;
}

export async function saveRecording(client: Client, context: SiteContext, metric: string | null, date: string, actorId: string, input: unknown) {
  const parsed = bodySchema.safeParse(input);
  if (!parsed.success) throw new ApiError(400, "Review the entry and attachments, then try again.");
  const { id, revision, version, values, attachments: draft, labourZones } = parsed.data;
  const scope = await recordingScope(client, context, metric);
  const prior = await currentRecord(client, context, scope.metric, id);
  if (revision && !prior) throw new ApiError(404, "This record is unavailable for correction.");
  const notice = await entryNotice(client, context, scope, date, prior);
  if (notice) throw new ApiError(403, notice);
  const kind = prior?.kind ?? await newStoredKind(client, context, scope);
  const references = await recordingChoices(client, context, scope);
  const form = entryFields(scope, kind, prior, references);
  if (form.version !== version) throw new ApiError(409, "The form changed. Reopen the entry to load the latest fields.");
  if (labourZones && (scope.metric !== "labour" || !usesDailyLabourCount(defaultSnapshot(scope, prior))))
    throw new ApiError(400, "This form does not use labour zones.");
  const original = recordValues(scope, prior);
  for (const [key, value] of Object.entries(values)) {
    const field = form.fields.find(field => field.id === key);
    if (!field) throw new ApiError(400, "This entry contains a field the form cannot edit.", key);
    if (field.locked && original[key] !== value) throw new ApiError(400, "This selection cannot be changed.", key);
    if (field.options && value && value !== original[key] && !field.options.some(option => option.id === value))
      throw new ApiError(400, "Choose an available option on this site.", key);
    if (key === "storeItemId" && !prior && value && (references?.createdDays?.get(value) ?? "") > date)
      throw new ApiError(400, "This store item was unavailable on the selected date.", key);
  }
  if ((scope.metric === "stores" || prior?.kind === "attendance") && prior && prior.row.date !== date)
    throw new ApiError(400, "This record’s date cannot change.", "date");
  if (scope.metric === "attendance" && !prior && form.fields.some(field => field.id === "employeeId" && field.options) &&
      (!values.employeeId || !references?.active.has(values.employeeId)))
    throw new ApiError(400, "Choose an active employee on this site.", "employeeId");
  const mode = attachmentMode(scope.metric, kind);
  const oldMedia = savedAttachments(prior);
  const media = await prepareAttachments(context, id, mode, oldMedia, draft, actorId);
  const expected = prepareRecord(scope, context, kind, id, date, values, prior, media.attachments.map(({ id, path, caption }) =>
    ({ id, path, caption })), labourZones);
  if (sameEntry(scope, expected, prior)) return { id, date };
  if (prior && (!revision || revision !== prior.revision))
    throw new ApiError(409, "This record changed while it was open. Reopen it to review the latest version.");
  if (["daily-work-notes", "labour", "stores"].includes(scope.metric)) {
    const sameDay = await storedRecords(client, context, scope.metric, { day: date });
    if (sameDay.some(row => row.row.id !== id && (scope.metric !== "stores" || recordValues(scope, row).storeItemId === values.storeItemId)))
      throw new ApiError(409, "A matching record already exists for this date. Open it to make a correction.");
  }
  if (hasMaterialMovement(scope, expected)) await validateStock(client, context, scope, expected);
  const uploaded: string[] = [];
  try {
    if (mode) await uploadAttachments(client, mode, media.uploads, uploaded);
    await writeRecord(client, context, scope, expected, revision);
  } catch (error) {
    if (sameEntry(scope, expected, await currentRecord(client, context, scope.metric, id))) return { id, date };
    if (mode) await deleteUnreferencedAttachments(client, mode, uploaded);
    failure(error);
  }
  if (mode) await deleteUnreferencedAttachments(client, mode, oldMedia.filter(old =>
    !media.attachments.some(item => item.path === old.path)).map(old => old.path).filter(path => !path.startsWith("data:")));
  return { id, date };
}

export async function recordingMedia(client: Client, context: SiteContext, metric: string | null, day: string, id: string | null, media: string | null) {
  const scope = await recordingScope(client, context, metric);
  if (!id || !z.uuid().safeParse(id).success) throw new ApiError(404, "This attachment is unavailable.");
  const record = await currentRecord(client, context, scope.metric, id);
  if (!record || record.row.date !== day) throw new ApiError(404, "This attachment is unavailable.");
  return readAttachment(client, context, record, media);
}
