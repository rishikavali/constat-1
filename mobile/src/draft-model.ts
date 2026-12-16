import type { LabourZoneDraft, LabourZones } from "../../shared/labour-zones";
import type { AttachmentDraft, AttendanceDay, AttendanceInput, Definition, Mark } from "../shared/contracts";

type DraftLocation = {
  key: string;
  siteId: string;
  metric: string;
  label: string;
  date: string;
};

export type EntryDraft = DraftLocation & {
  kind: "records" | "machinery-usage" | "diesel";
  register: string;
  id: string;
  baseDate: string;
  revision: string | null;
  version: number;
  template: string;
  machineUnit?: string;
  values: Record<string, string>;
  attachments?: AttachmentDraft[];
  labourZones?: LabourZones;
  labourZoneDrafts?: LabourZoneDraft[];
  submitted?: true;
};

export type AttendanceDraft = DraftLocation & {
  kind: "attendance";
  baseline: string;
  revision?: string;
  marks: Record<string, Mark>;
  submitted?: AttendanceInput[];
};

export type LocalDraft = EntryDraft | AttendanceDraft;

export function templateStamp({ version, fields }: Definition) {
  return JSON.stringify([version, fields.map(field => [
    field.id, field.dataType, field.unit, field.required, field.sourceMetricId, field.locked,
    field.showIf?.id, field.showIf?.value,
    field.choices?.map(choice => choice.id).sort(),
  ])]);
}

function markValues(mark: Mark | null) {
  if (!mark) return null;
  return [mark.status, mark.notes ?? "", Object.entries(mark.values)
    .filter(([, value]) => value !== "").sort(([a], [b]) => a.localeCompare(b))];
}

export function attendanceStamp(sheet: AttendanceDay) {
  return JSON.stringify([...sheet.rows].sort((a, b) => a.employeeId.localeCompare(b.employeeId)).map(row => [
    row.employeeId, row.recordId, templateStamp(row.definition), markValues(row.saved),
  ]));
}

export function savedAttendanceMatches(sheet: AttendanceDay, entries: AttendanceInput[]) {
  const saved = new Map(sheet.rows.map(row => [row.employeeId, row.saved]));
  return entries.length > 0 && entries.every(entry => {
    const mark = saved.get(entry.employeeId);
    return mark && JSON.stringify(markValues(mark)) === JSON.stringify(markValues({ ...entry, notes: entry.notes.trim() }));
  });
}
