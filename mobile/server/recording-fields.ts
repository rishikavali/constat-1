import { isCustomMaterial } from "@/lib/custom-material";
import { entryParameterValues } from "@/lib/custom-tracking";
import { defaultExtraParameters } from "@/lib/default-tracking";
import { parseDropdownValue } from "@/lib/linked-metric";
import { businessDay } from "@/lib/entry-edit-window";
import { issueIsOverdue, issueStatuses } from "@/lib/operations-models";
import { displayDate } from "@/lib/format";
import { readAllRows } from "@/lib/supabase/read-all";
import { legacyFieldValues } from "@/lib/versioned-tracking";
import { WORK_QUANTITY, WORK_REMARKS } from "@/lib/work-sheet";
import { savedAttachments } from "./recording-media";
import type { Field, RecordRow, RegisterColumn } from "../shared/contracts";
import { customFields, defaultSnapshot, isMaterialMetric, workDefinition, type RecordingScope, type Stored } from "./recording-data";
import { fieldDefinition, type Client, type SiteContext } from "./workspace";

type Option = NonNullable<Field["options"]>[number];
type Choices = { field: string; choices: Option[]; active: Set<string>; createdDays?: Map<string, string> };
const choices = (values: readonly string[]): Option[] => values.map(value => ({ id: value, label: value }));
const moves = choices(["Received", "Consumed"]);
const marks = choices(["Present", "Absent"]);
const used = [{ id: "Yes", label: "Used" }, { id: "No", label: "Not used" }];
const count = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 });
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });

export function isMaterial(scope: RecordingScope) {
  return isMaterialMetric(scope.metric) || !!scope.definition && isCustomMaterial(scope.db, scope.definition);
}
export function isWork(scope: RecordingScope) { return workDefinition(scope.definition); }

function basicField(id: string, name: string, dataType: Field["dataType"]): Field {
  return { id, name, dataType, unit: "", required: false };
}

function parameters(scope: RecordingScope, record?: Stored) {
  return scope.definition ? customFields(scope.definition, record) : defaultSnapshot(scope, record).parameters;
}

export function hasMaterialMovement(scope: RecordingScope, record?: Stored) {
  const fields = parameters(scope, record);
  return isMaterial(scope) && fields.some(field => field.id === "type" && field.dataType === "text") &&
    fields.some(field => field.id === "quantity" && field.dataType === "number");
}

export function recordValues(scope: RecordingScope, record?: Stored): Record<string, string> {
  if (!record) {
    if (hasMaterialMovement(scope)) return { type: "Received" };
    if (scope.metric === "issues") return { status: "Open" };
    return {};
  }
  if (record.kind === "custom") return entryParameterValues(record.row);
  if (record.kind === "versioned") return record.row.values;
  const values = legacyFieldValues(record.row, defaultSnapshot(scope, record));
  if (record.kind === "issue") return {
    ...values, assignedTo: record.row.assignedTo ?? "", targetResolutionDate: record.row.targetResolutionDate ?? "",
  };
  return values;
}

export async function recordingChoices(client: Client, context: SiteContext, scope: RecordingScope): Promise<Choices | undefined> {
  const siteId = context.site.id;
  if (scope.metric === "attendance") {
    const { data } = await readAllRows((from, to) => client.rpc("attendance_employee_roster", { target_project_id: siteId }, { count: "exact" })
      .order("id").range(from, to));
    return { field: "employeeId", active: new Set(data.filter(row => row.status === "active").map(row => row.id)),
      choices: data.map(row => ({ id: row.id, label: row.name, detail: row.designation })).sort((a, b) => a.label.localeCompare(b.label)) };
  }
  if (scope.metric === "stores") {
    const { data } = await readAllRows((from, to) => client.rpc("store_usage_items", { target_project_id: siteId }, { count: "exact" })
      .order("id").range(from, to));
    return { field: "storeItemId", active: new Set(data.filter(row => row.status === "Active").map(row => row.id)),
      choices: data.map(row => ({ id: row.id, label: row.name })).sort((a, b) => a.label.localeCompare(b.label)),
      createdDays: new Map(data.map(row => [row.id, businessDay(Date.parse(row.created_at))])) };
  }
  if (scope.metric === "issues") {
    const { data } = await readAllRows((from, to) => client.rpc("site_issue_assignees", { target_project_id: siteId }, { count: "exact" })
      .order("id").range(from, to));
    return { field: "assignedTo", active: new Set(data.map(row => row.id)),
      choices: data.map(row => ({ id: row.id, label: row.name })).sort((a, b) => a.label.localeCompare(b.label)) };
  }
  return undefined;
}

function decorate(scope: RecordingScope, field: Field, values: Record<string, string>, references?: Choices, record?: Stored): Field {
  const { id } = field;
  if (references?.field === id && field.dataType === "text") {
    const saved = record ? recordValues(scope, record)[id] : "";
    const oldName = record?.kind === "issue" ? record.row.assignedToName : undefined;
    return { ...field,
      options: references.choices.filter(option => references.active.has(option.id)),
      valueLabel: references.choices.find(option => option.id === values[id])?.label || (saved ? oldName || "Saved selection" : undefined),
      locked: scope.metric === "stores" && !!record,
    };
  }
  if (id === "type" && hasMaterialMovement(scope, record) && field.dataType === "text") return { ...field, options: moves };
  if (id === "status" && scope.metric === "attendance" && field.dataType === "text") return { ...field, options: marks };
  if (id === "status" && scope.metric === "issues" && field.dataType === "text") return { ...field, options: choices(issueStatuses) };
  if (id === "used" && scope.metric === "stores" && field.dataType === "text") return { ...field, options: used, name: "Usage" };
  return { ...field, multiline: ["notes", "remarks", "works", "resolutionNotes", WORK_REMARKS].includes(id) ||
    (id === "description" && scope.metric === "issues") };
}

/** Build the editor from the existing workflow and the saved definition. */
export function entryFields(scope: RecordingScope, kind: Stored["kind"], record?: Stored, references?: Choices) {
  const params = parameters(scope, record);
  const values = recordValues(scope, record);
  const version = scope.definition
    ? record?.kind === "custom" ? record.row.definition?.version ?? scope.definition.version : scope.definition.version
    : defaultSnapshot(scope, record).version;
  const { fields: all } = fieldDefinition(params, version);
  let fields = all;
  if (kind === "account" || kind === "issue" || kind === "store") {
    const extraIds = new Set(defaultExtraParameters(defaultSnapshot(scope, record)).map(field => field.id));
    const extras = all.filter(field => extraIds.has(field.id));
    if (kind === "account") fields = [...all.filter(field => ["amount", "description"].includes(field.id)), ...extras];
    if (kind === "issue") {
      const legacy = (id: string, name: string, type: Field["dataType"]) =>
        ({ ...(all.find(field => field.id === id) ?? basicField(id, name, type)), name });
      fields = [
        { ...legacy("title", "Issue", "text"), required: true },
        { ...legacy("description", "Details", "text"), required: false },
        basicField("assignedTo", "Assigned to", "text"),
        basicField("targetResolutionDate", "Due date", "date"),
        { ...legacy("status", "Status", "text"), required: true },
        { ...legacy("resolutionNotes", "Resolution notes", "text"), showIf: { id: "status", value: "Resolved" } },
        ...extras.filter(field => !["assignedTo", "targetResolutionDate"].includes(field.id)),
      ];
    }
    if (kind === "store") fields = [...all.filter(field => ["storeItemId", "used"].includes(field.id)), ...extras];
  }
  if (kind === "material") fields = fields.filter(field => field.id !== "vehicle");
  if (kind === "attendance") fields = fields.filter(field => ["status", "notes"].includes(field.id));
  if (isWork(scope)) fields = fields.filter(field => [WORK_QUANTITY, WORK_REMARKS].includes(field.id)).map(field =>
    field.id === WORK_QUANTITY ? { ...field, required: true } : field);
  if (!scope.definition) fields = fields.filter(field => !(field.id === "date" && field.dataType === "date"));
  // Operational identities, media paths, and store master fields are server-owned.
  fields = fields.filter(field => field.id !== "photo" && !(scope.metric === "issues" && field.id === "reportedBy") &&
    !(scope.metric === "stores" && ["name", "category", "specification", "totalQuantity", "unit", "status"].includes(field.id)));
  fields = fields.map(field => {
    const styled = decorate(scope, field, values, references, record);
    if (hasMaterialMovement(scope, record) && ["supplier", "reference", "vehicle"].includes(field.id))
      return { ...styled, showIf: { id: "type", value: "Received" } };
    return styled;
  });
  return { version: version ?? 1, fields };
}

export function recordDetails(scope: RecordingScope, record: Stored, references?: Choices) {
  const values = recordValues(scope, record);
  const fields = fieldDefinition(parameters(scope, record)).fields;
  if (record.kind === "issue") fields.push(basicField("assignedTo", "Assigned to", "text"), basicField("targetResolutionDate", "Due date", "date"));
  if (record.kind === "material" && record.row.area) {
    fields.push(basicField("area", "Consumption area", "text"));
    values.area = record.row.area;
  }
  return fields.filter(field => field.id !== "photo" && !(field.id === "date" && field.dataType === "date" && !scope.definition) &&
    (scope.metric !== "work-log" || ["description", "unit", "quantity", "remarks"].includes(field.id)) &&
    (!isWork(scope) || [WORK_QUANTITY, WORK_REMARKS].includes(field.id))).flatMap(field => {
    const value = values[field.id];
    return value?.trim() ? [{ field: decorate(scope, field, values, references, record), value }] : [];
  });
}

const dateColumn: RegisterColumn = { key: "date", label: "Date", width: 104, singleLine: true };
const statusColumn: RegisterColumn = { key: "status", label: "Status", width: 120, status: true };

export function registerColumns(scope: RecordingScope): RegisterColumn[] {
  if (isWork(scope) || scope.metric === "work-log") return [dateColumn,
    { key: "name", label: "Work item", width: 148, primary: true },
    { key: "quantity", label: "Quantity executed", width: 134, numeric: true },
    { key: "unit", label: "Unit", width: 85 },
  ];
  if (hasMaterialMovement(scope)) return [dateColumn,
    { key: "type", label: "Type", width: 102, primary: true },
    { key: "quantity", label: "Quantity", width: 88, numeric: true },
    { key: "unit", label: "Unit", width: 82 },
  ];
  switch (scope.metric) {
    case "accounts": return [dateColumn,
      { key: "description", label: "Description", width: 150, primary: true },
      { key: "amount", label: "Amount (₹)", width: 106, numeric: true, singleLine: true },
      { key: "bill", label: "Bill", width: 86 },
    ];
    case "issues": return [dateColumn,
      { key: "title", label: "Issue", width: 154, primary: true },
      { key: "assignedTo", label: "Assigned to", width: 115 },
      { ...dateColumn, key: "due", label: "Due date" }, statusColumn,
    ];
    case "stores": return [dateColumn,
      { key: "name", label: "Item", width: 145, primary: true },
      { key: "usage", label: "Usage", width: 102 },
    ];
    case "attendance": return [dateColumn,
      { key: "name", label: "Employee", width: 142, primary: true }, statusColumn,
      { key: "notes", label: "Notes", width: 141 },
    ];
    case "daily-work-notes": return [dateColumn,
      { key: "works", label: "Works executed", width: 173, primary: true },
      { key: "photos", label: "Photos", width: 88 },
    ];
    case "labour": return [dateColumn,
      { key: "count", label: "Labour count", width: 102, numeric: true },
      { key: "notes", label: "Notes", width: 134 },
    ];
    default: {
      const fields = parameters(scope).filter(field => !["date", "photo"].includes(field.id));
      const primary = fields.find(field => field.dataType === "text" || field.dataType === "dropdown");
      return [dateColumn, ...fields.map(field => ({
        key: field.id, label: field.name, width: field.dataType === "number" ? 108 : 147,
        primary: field === primary, numeric: field.dataType === "number",
      }))];
    }
  }
}

export function listRow(scope: RecordingScope, record: Stored, references?: Choices): RecordRow {
  const values = recordValues(scope, record);
  const fields = parameters(scope, record);
  const field = fields.find(param => param.id === (isWork(scope) ? WORK_QUANTITY : "quantity"));
  const formatted = field && values[field.id]?.trim() && Number.isFinite(Number(values[field.id]))
    ? count.format(Number(values[field.id])) : "";
  const unit = (scope.metric === "work-log" ? values.unit || field?.unit : field?.unit) ?? "";
  const measured = formatted ? [formatted, unit].filter(Boolean).join(" ") : undefined;
  const ref = references?.choices.find(item => item.id === values[references.field])?.label;
  const base = { id: record.row.id, date: record.row.date, metric: scope.metric, title: scope.label };
  const date = displayDate(record.row.date);
  const cells = (parts: Record<string, string | undefined>) =>
    Object.fromEntries(Object.entries({ date, ...parts }).map(([key, value]) => [key, value ?? ""]));
  if (hasMaterialMovement(scope, record)) return { ...base, title: values.type || scope.label,
    detail: values.supplier || values.reference, value: measured, cells: cells({ type: values.type, quantity: formatted, unit }) };
  if (isWork(scope) || scope.metric === "work-log") {
    const work = isWork(scope);
    const title = work ? base.title : values.description || "Earlier work entry";
    const remarks = values[work ? WORK_REMARKS : "remarks"];
    return { ...base, title, detail: remarks, value: measured, cells: cells({ name: title, quantity: formatted, unit }) };
  }
  switch (scope.metric) {
    case "accounts": {
      const value = values.amount && Number.isFinite(Number(values.amount)) ? currency.format(Number(values.amount)) : undefined;
      return { ...base, title: values.description || base.title, value, cells: cells({
        description: values.description, amount: value, bill: record.kind === "account" && record.row.photo ? "Attached" : "",
      }) };
    }
    case "issues": {
      const detail = record.kind === "issue" && issueIsOverdue(record.row, businessDay()) ? values.status + " · Overdue" : values.status;
      const value = values.targetResolutionDate ? displayDate(values.targetResolutionDate) : undefined;
      const assignee = record.kind === "issue" ? record.row.assignedToName?.trim() : undefined;
      return { ...base, title: values.title || base.title, detail, value, cells: cells({
        title: values.title, assignedTo: assignee || ref || (values.assignedTo ? "Saved assignee" : "Unassigned"), due: value, status: detail,
      }) };
    }
    case "stores": {
      const title = ref || "Saved store item";
      const value = values.used === "Yes" ? "Used" : values.used === "No" ? "Not used" : "";
      return { ...base, title, value, cells: cells({ name: title, usage: value }) };
    }
    case "attendance": return { ...base, title: ref || base.title, value: values.status,
      cells: cells({ name: ref, status: values.status, notes: values.notes }) };
    case "daily-work-notes": {
      const photos = savedAttachments(record).length;
      return { ...base, detail: values.works?.split("\n")[0] || values.remarks,
        cells: cells({ works: values.works?.split("\n").filter(Boolean).join(" · "), photos: photos ? photos + (photos === 1 ? " photo" : " photos") : "" }) };
    }
    case "labour": return { ...base, value: values.count, cells: cells({ count: values.count, notes: values.notes }) };
    default: {
      const displayedFields = fields.filter(field => !["date", "photo"].includes(field.id));
      const displayed = cells(Object.fromEntries(displayedFields.map(field => {
        const value = values[field.id];
        return [field.id, !value ? "" : field.dataType === "dropdown" ? parseDropdownValue(value)?.label ?? "Saved selection"
          : field.dataType === "number" ? [value, field.unit].filter(Boolean).join(" ") : value];
      })));
      if (!scope.metric.startsWith("custom:")) return { ...base, cells: displayed };
      const descriptions = displayedFields.filter(field => ["text", "dropdown"].includes(field.dataType) && displayed[field.id]);
      const numeric = displayedFields.find(field => field.dataType === "number" && displayed[field.id]);
      return { ...base, cells: displayed, title: displayed[descriptions[0]?.id] || base.title,
        detail: displayed[descriptions[1]?.id], value: numeric && displayed[numeric.id] };
    }
  }
}
