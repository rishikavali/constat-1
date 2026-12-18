import { dieselStorageNumber } from "../../shared/machinery-calculations";
import type { AttendanceDay, EntryForm, MachineryForm } from "../shared/contracts";
import { MobileApi, RequestError } from "./client";
import { attendanceStamp, savedAttendanceMatches, templateStamp, type AttendanceDraft, type EntryDraft } from "./draft-model";

export type SaveResult = { id: string; date: string };
type EntryState = EntryForm | MachineryForm;

export function draftEntryPath(api: MobileApi, draft: Pick<EntryDraft, "siteId" | "kind" | "metric">, date: string, id?: string) {
  return api.sitePath(draft.siteId, draft.kind + "/entry", date) +
    (draft.kind === "records" ? "&metric=" + encodeURIComponent(draft.metric) : "") +
    (id ? "&id=" + encodeURIComponent(id) : "");
}

export function entryTemplate(form: EntryState) {
  return JSON.stringify([templateStamp(form.definition), "machines" in form ? [form.machineField, form.legacyDiesel] : form.attachmentMode]);
}

export function draftMeterUnit(form: MachineryForm, values: Record<string, string>) {
  const keeping = !!form.record && form.values.machineId === values.machineId;
  return keeping ? form.savedUnit ?? "" : form.machines.find(machine => machine.id === values.machineId)?.meterUnit || values.unit || "";
}

function requireEditable(form: EntryState | AttendanceDay) {
  if (!form.canEdit) throw new Error(form.notice ?? "You can’t edit this entry on this site.");
}

export function checkEntryDraft(draft: EntryDraft, form: EntryState) {
  requireEditable(form);
  if (draft.revision !== form.revision)
    throw new Error("This saved record changed. Review it in the register before making a correction.");
  if (draft.version !== form.definition.version || draft.template !== entryTemplate(form))
    throw new Error("This form has changed. Open the register to use its current fields.");
  if ((form.minimumDay && draft.date < form.minimumDay) || draft.date !== form.date && !form.allowDateChange)
    throw new Error("This draft’s date is no longer editable.");
  if ("machines" in form && (draft.machineUnit !== draftMeterUnit(form, draft.values) ||
    form.machineField && draft.values.machineId && draft.values.machineId !== form.values.machineId &&
    !form.machines.some(machine => machine.id === draft.values.machineId)))
    throw new Error("The selected machine or its meter unit changed. Review the machine before starting a new entry.");
}

async function readEntry(api: MobileApi, draft: EntryDraft, date: string, id?: string) {
  return api.request<EntryState>(draftEntryPath(api, draft, date, id));
}

async function matchesSubmission(api: MobileApi, draft: EntryDraft, record: EntryState) {
  if (record.definition.version !== draft.version) return false;
  // Work Sheet corrections expose the original raw quantity and notes in details.
  const saved = { ...Object.fromEntries(record.details.map(({ field, value }) => [field.id, value])), ...record.values };
  const fields = new Map(record.definition.fields.map(field => [field.id, field]));
  const legacyDiesel = "legacyDiesel" in record && record.legacyDiesel;
  if (!Object.entries(draft.values).every(([key, value]) => {
    const fromServer = saved[key] ?? "";
    const field = fields.get(key);
    if (value === fromServer) return true;
    if (!value.trim() || !fromServer.trim()) return value.trim() === fromServer.trim();
    if (field?.dataType !== "number") return value.trim() === fromServer;
    const amount = Number(value);
    if (!Number.isFinite(amount)) return false;
    const usesStoredPrecision = legacyDiesel && ["litres", "costPerLitre", "meterReading"].includes(key) && amount >= 0;
    return (usesStoredPrecision ? dieselStorageNumber(amount) : amount) === Number(fromServer);
  })) return false;
  if (draft.labourZones && (!("labourZones" in record) ||
      JSON.stringify(draft.labourZones) !== JSON.stringify(record.labourZones))) return false;
  if (!draft.attachments) return true;
  const savedAttachments = record.attachments ?? [];
  if (savedAttachments.length !== draft.attachments.length) return false;
  for (const [index, item] of draft.attachments.entries()) {
    const actual = item.slot ? savedAttachments.find(photo => photo.slot === item.slot) : savedAttachments[index];
    if (!actual || actual.mime !== item.mime || actual.caption !== item.caption.trim()) return false;
    if (!item.base64) {
      if (item.id !== actual.id) return false;
    } else {
      const path = api.sitePath(draft.siteId, draft.kind + "/media", draft.date) +
        (draft.kind === "records" ? "&metric=" + encodeURIComponent(draft.metric) : "") +
        "&id=" + encodeURIComponent(draft.id) + "&attachment=" + encodeURIComponent(actual.id);
      const media = await api.request<{ base64: string }>(path);
      if (media.base64 !== item.base64) return false;
    }
  }
  return true;
}

export async function recoverEntry(api: MobileApi, draft: EntryDraft): Promise<SaveResult | undefined> {
  if (draft.submitted) {
    const stored = await readEntry(api, draft, draft.date, draft.id).catch(error => {
      if (error instanceof RequestError && error.status === 404) return undefined;
      throw error;
    });
    // A new entry ID is unique to this form. An existing ID needs both
    // the original revision check and a comparison with what was submitted.
    if (stored && (draft.revision === null || await matchesSubmission(api, draft, stored)))
      return { id: stored.id, date: stored.date };
  }

  const form = await readEntry(api, draft, draft.revision ? draft.baseDate : draft.date, draft.revision ? draft.id : undefined);
  checkEntryDraft(draft, form);
  return undefined;
}

export async function recoverAttendance(api: MobileApi, draft: AttendanceDraft) {
  const path = api.sitePath(draft.siteId, "attendance", draft.date);
  const receipt = draft.submitted && draft.revision ? "&submissionId=" + encodeURIComponent(draft.key) : "";
  const sheet = await api.request<AttendanceDay>(path + receipt);
  if (draft.submitted && (draft.revision ? sheet.submissionApplied : savedAttendanceMatches(sheet, draft.submitted))) return sheet;
  requireEditable(sheet);
  if (draft.revision && sheet.revision !== draft.revision || draft.baseline !== attendanceStamp(sheet))
    throw new RequestError(409, "Attendance or its form changed for this date. Your draft is still on this device. Review the saved attendance before starting again.");
  return undefined;
}
