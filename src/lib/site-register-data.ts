import { attendanceDays } from "./attendance-days";
import { savedAttendanceMarks } from "./attendance-overview";
import { isCustomMaterial, materialEntryUnit } from "./custom-material";
import { recordFieldColumns, recordedFieldValue } from "./custom-record-presentation";
import { entryParameterValues } from "./custom-tracking";
import { kolkataDay, isCalendarDay } from "./dashboard-date-range";
import { defaultMetricConfiguration, defaultMetricLabel, materialMetricIds } from "./default-tracking";
import { dieselAmount, recordedDieselAmounts } from "./diesel-amount";
import { employeeRegisterRows, visibleEmployeeRegisters } from "./employee-register";
import { expensesInPeriod } from "./expense-register";
import { displayDate, inRange, money, number } from "./format";
import { dropdownFieldLabel } from "./linked-metric";
import { machineIdentity, machineIdentityText, machineRegisterFields, machineRegisterValue, machineTypeField, siteMachineRecords } from "./machine-register";
import { machineryUsageEntries, machineryUsageMeasureLabel, machineryUsageUnitLabel, recordedMachineryUsage } from "./machinery-usage";
import { units, type Database } from "./models";
import type { ReportCell, ReportMeasure } from "./operational-report";
import { savedStoreUsage } from "./store-checklist";
import { projectVersionedEntries, recordDefinition, type VersionedTrackingEntry } from "./versioned-tracking";
import { visibleWorkItems } from "./work-item-selection";
import { WORK_QUANTITY, WORK_REMARKS, WORK_REMOVED, workEntryUnit, workItemRatesForSite } from "./work-sheet";

export type ReportChoice = { id: string; label: string };
type ReportRecord = {
  id: string;
  date: string;
  createdAt?: string;
  filterId?: string;
  cells: ReportCell[];
  search?: (ReportCell | null | undefined)[];
  measures?: ReportMeasure[];
  usageRecorded?: boolean;
};
type RegisterTable = { title?: string; columns: string[]; records: ReportRecord[] };
type RegisterData = { tables: RegisterTable[]; choices?: ReportChoice[] };
export type RegisterReportContext = {
  db: Database;
  projectId: string;
  viewIds: readonly string[] | null;
  canViewWorkValues?: boolean;
  fleetNames?: ReadonlyMap<string, string>;
  attendancePeople?: readonly { id: string; name: string }[];
  storeItems?: readonly { id: string; name: string }[];
};

const textValue = (value: string | undefined) => value?.trim() ? value : "—";
const formattedDate = (value: string) => isCalendarDay(value) ? displayDate(value) : "—";
const numericValue = (value: string | number | null | undefined) =>
  value != null && String(value).trim() && Number.isFinite(Number(value)) ? Number(value) : null;
const numericCell = (value: string | number | null | undefined) => {
  const quantity = numericValue(value);
  return quantity === null ? "—" : number(quantity, 6);
};
const amountCell = (value: number | null) => value === null ? "—" : money(value);
const measure = (label: string, quantity: number | null, unit?: string): ReportMeasure[] =>
  quantity === null ? [] : [{ label, quantity, unit }];
const currency = (label: string, amount: number | null): ReportMeasure[] =>
  amount === null ? [] : [{ label, quantity: amount, currency: true }];
const descending = (a: ReportRecord, b: ReportRecord) =>
  b.date.localeCompare(a.date) || (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || a.id.localeCompare(b.id);
const byId = <T extends { id: string }>(rows: readonly T[]) => new Map(rows.map(row => [row.id, row]));
const namedOptions = (rows: readonly { id: string; name: string }[]) =>
  [...byId(rows.filter(row => row.id && row.name)).values()].map(row => ({ id: row.id, label: row.name }))
    .sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
const table = (columns: string[], records: ReportRecord[], choices?: ReportChoice[]): RegisterData =>
  ({ tables: [{ columns, records }], choices });

function earlierFields(
  entries: VersionedTrackingEntry[],
  represented: readonly { id: string }[],
  filterId: (entry: VersionedTrackingEntry) => string,
): RegisterTable[] {
  const shown = new Set(represented.map(row => row.id));
  const records = entries.filter(row => !shown.has(row.id)).map(row => {
    const values = row.definition.parameters.flatMap(field => {
      const value = row.values[field.id];
      if (!value?.trim()) return [];
      // Private attachments remain available from the signed-in record view.
      const label = ["photo", "billPhoto"].includes(field.id) ? "Attached" :
        field.dataType === "date" ? formattedDate(value) :
          field.dataType === "number" ? [numericCell(value), field.unit].filter(Boolean).join(" ") : value;
      return [`${field.name}: ${label}`];
    });
    return { id: row.id, date: row.date, createdAt: row.createdAt, filterId: filterId(row),
      cells: [formattedDate(row.date), values.join("\n") || "—"] };
  }).sort(descending);
  return records.length ? [{ title: "Earlier field versions", columns: ["Date", "Recorded values"], records }] : [];
}

export function registerReportData(context: RegisterReportContext, id: string, range: { from: string; to: string; filterId: string }): RegisterData {
  const { db, projectId, viewIds, fleetNames } = context;
  const scoped = <T extends { projectId: string }>(rows: T[]) => rows.filter(row => row.projectId === projectId);
  const configured = (id: string) => scoped(db.defaultTrackingEntries).filter(row => row.metricId === id);
  const canView = (id: string) => viewIds === null || viewIds.includes(id);

  if (id === "machinery") {
    const machines = siteMachineRecords(db, projectId, viewIds);
    return table(machineRegisterFields.map(field => field.title), [...machines.values()].map(row => ({
      id: row.id, date: kolkataDay(row.createdAt), createdAt: row.createdAt,
      cells: machineRegisterFields.map(field => machineRegisterValue(row.values, field.key)),
    })).sort(descending));
  }

  if (id === "daily-machinery-usage") {
    const machines = siteMachineRecords(db, projectId, viewIds);
    const entries = machineryUsageEntries(db, projectId).filter(row => row.values.status === "Used");
    const names = entries.map(row => ({ id: row.values.machineId,
      name: machineIdentity(machines.get(row.values.machineId)?.values, row.values.machineName, fleetNames?.get(row.values.machineId)).name }));
    return table(["Date", "Machine", machineTypeField.title, "Opening meter", "Closing meter", "Usage"], entries.map(row => {
      const { machineId, machineName, opening, closing, remarks } = row.values;
      const usage = recordedMachineryUsage(row);
      const unit = usage ? machineryUsageUnitLabel(usage.unit) : "";
      return { id: row.id, date: row.date, filterId: machineId,
        cells: [formattedDate(row.date), machineIdentityText(machines.get(machineId)?.values, machineName, fleetNames?.get(machineId)),
          machineRegisterValue(machines.get(machineId)?.values, "type"),
          numericCell(opening), numericCell(closing),
          usage ? `${numericCell(usage.quantity)} ${unit || "—"}` : "—"],
        search: [remarks], usageRecorded: usage !== null,
        measures: usage && unit ? measure(machineryUsageMeasureLabel(unit), usage.quantity, unit) : [] };
    }).sort((a, b) => b.date.localeCompare(a.date) || String(a.cells[1]).localeCompare(String(b.cells[1])) || a.id.localeCompare(b.id)), namedOptions(names));
  }

  if (id === "diesel") {
    const machines = siteMachineRecords(db, projectId, viewIds);
    const machineCells = (id: string) => {
      const values = machines.get(id)?.values;
      return [values?.name || "Historical machine", machineRegisterValue(values, "type")];
    };
    const current: ReportRecord[] = scoped(db.diesel).map(row => ({
      ...row, filterId: row.machineId,
      cells: [formattedDate(row.date), ...machineCells(row.machineId), `${numericCell(row.litres)} L`, amountCell(dieselAmount(row))],
      search: [row.notes, row.meterReading],
      measures: [...measure("Total litres", row.litres, "L"), ...currency("Total cost", dieselAmount(row))],
    }));
    const combined = byId(current);
    for (const row of configured("diesel")) {
      const { machineId, notes, meterReading } = row.values;
      const { quantity, amount } = recordedDieselAmounts(row.values);
      const unit = row.definition.parameters.find(field => field.id === "litres")?.unit ?? "";
      combined.set(row.id, { id: row.id, date: row.date, createdAt: row.createdAt, filterId: machineId,
        cells: [formattedDate(row.date), ...machineCells(machineId), quantity === null ? "—" : `${numericCell(quantity)} ${unit}`.trim(), amountCell(amount)],
        search: [notes, meterReading],
        measures: [...measure("Total litres", quantity, "L"), ...currency("Total cost", amount)] });
    }
    const namesForFilters = [...combined.values()].map(row => ({ id: row.filterId ?? "", name: String(row.cells[1]) }));
    return table(["Date", "Machine", machineTypeField.title, "Quantity", "Amount"], [...combined.values()].sort(descending), namedOptions(namesForFilters));
  }

  if (id === "employees") {
    const registers = visibleEmployeeRegisters(db, projectId, viewIds);
    return {
      choices: registers.map(row => ({ id: row.category, label: row.type === "Technical" ? "Technical" : "Non-technical" })),
      tables: registers.filter(register => !range.filterId || register.category === range.filterId).map(register => ({
        title: register.heading, columns: ["Employee", "Designation", "Employee code", "Status"],
        records: employeeRegisterRows(db, projectId, register).map(row => ({
          id: row.id, date: "", filterId: register.category,
          cells: [row.values.name, row.values.designation, row.values.code, row.values.status].map(textValue),
        })),
      })),
    };
  }

  if (id === "attendance") {
    const { entries, projected } = savedAttendanceMarks(db, projectId, "", "", true);
    const people = new Map((context.attendancePeople ?? scoped(projected.employees).filter(row =>
      canView(row.employeeType === "Non-Technical" ? "non-technical-employees" : "employees")))
      .map(person => [person.id, person.name]));
    for (const entry of entries) if (!people.has(entry.employeeId))
      people.set(entry.employeeId, "Saved employee");
    const days = attendanceDays(entries, projectId, "", "");
    const records = days.map(day => {
      const mark = day.entries.find(row => row.employeeId === range.filterId);
      const present = range.filterId ? Number(mark?.status === "Present") : day.present;
      const absent = range.filterId ? Number(mark?.status === "Absent") : day.absent;
      return {
        id: day.id, date: day.date, filterId: people.has(range.filterId) ? range.filterId : undefined,
        cells: [formattedDate(day.date), ...(range.filterId ? [mark?.status ?? "Not recorded"] : [present, absent])],
        measures: [...measure("Total present", present, "employee-days"), ...measure("Total absent", absent, "employee-days")],
      };
    });
    return table(["Date", ...(range.filterId ? ["Attendance"] : ["Total present", "Total absent"])],
      records, namedOptions([...people].map(([id, name]) => ({ id, name }))));
  }

  if (id === "labour") {
    const entries: ReportRecord[] = scoped(projectVersionedEntries(db).labour).map(row => ({
      ...row, cells: [formattedDate(row.date), row.count, textValue(row.notes)], measures: measure("Total labour", row.count, "person-days"),
    }));
    const combined = byId(entries);
    for (const row of configured("labour"))
      if (!combined.has(row.id)) combined.set(row.id, { ...row, cells: [formattedDate(row.date), "—", textValue(row.values.notes)] });
    return table(["Date", "Labourers present", "Notes"], [...combined.values()].sort(descending));
  }

  if (id === "accounts") {
    const categories = new Map(scoped(db.accountCategories).map(row => [row.id, row.name]));
    const rows = expensesInPeriod(projectVersionedEntries(db).accounts, projectId);
    const report = table(["Date", "Description", "Amount (₹)", "Bill"], rows.map(row => ({
      ...row, filterId: row.categoryId, cells: [formattedDate(row.date), row.description, money(row.amount), row.photo ? "Attached" : "—"],
      search: [row.entryNumber, row.amount, row.party, row.reference, row.notes, row.paymentMode, categories.get(row.categoryId)],
      measures: currency("Total expenses", row.amount),
    })), namedOptions([...categories].map(([id, name]) => ({ id, name }))));
    report.tables.push(...earlierFields(configured(id).filter(row => row.values.type !== "Receipt"), rows, row => row.values.categoryId));
    return report;
  }

  if (id === "work-log") {
    const items = new Map(visibleWorkItems(db, projectId, viewIds).map(item => [item.definition.id, item.label]));
    const rateFor = context.canViewWorkValues ? workItemRatesForSite(db.workItemRateEvents, projectId) : undefined;
    const records = scoped(db.customTrackingEntries).flatMap(entry => {
      const name = items.get(entry.definitionId);
      const values = entryParameterValues(entry);
      if (!name || values[WORK_REMOVED] === "Yes") return [];
      const unit = workEntryUnit(entry);
      const quantity = numericValue(values[WORK_QUANTITY]);
      const rate = rateFor?.(entry.definitionId, unit) ?? null;
      const value = rate === null || quantity === null ? null : quantity * rate;
      return [{ ...entry, filterId: entry.definitionId, cells: [formattedDate(entry.date), name, numericCell(quantity), textValue(unit),
        ...(rateFor ? [amountCell(rate), amountCell(value)] : [])], search: [values[WORK_REMARKS]],
        measures: [...(unit ? measure("Quantity executed", quantity, unit) : []), ...currency("Total value of work recorded", value)] }];
    });
    return table(["Date", "Work item", "Quantity executed", "Unit", ...(rateFor ? ["Rate (₹/unit)", "Value (₹)"] : [])], records.sort(descending),
      namedOptions([...items].map(([id, name]) => ({ id, name }))));
  }

  if (id === "daily-work-notes") {
    return table(["Date", "Works executed", "Photos"], configured(id).map(row => ({
      ...row, cells: [formattedDate(row.date), textValue(row.values.works?.split("\n").filter(Boolean).join(" · ")),
        row.diaryPhotos?.length ? row.diaryPhotos.length : "—"], search: [row.values.remarks],
    })).sort(descending));
  }

  if (id === "store-items") {
    return table(["Item", "Status"], scoped(db.storeItems)
      .toSorted((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
      .map(row => ({ ...row, date: "", cells: [row.name, row.status] })));
  }

  if (id === "store-usage") {
    const choices = new Map((context.storeItems ?? (canView("store-items") ? scoped(db.storeItems) : []))
      .map(item => [item.id, item.name]));
    const usage = savedStoreUsage(db, projectId);
    const records: ReportRecord[] = usage.map(row => ({
      ...row, filterId: row.storeItemId,
      cells: [formattedDate(row.date), choices.get(row.storeItemId) ?? "Historical store item", row.used === "Yes" ? "Used" : "Not used"],
    }));
    const included = new Set(usage.map(row => row.versionedEntryId ?? row.id));
    for (const row of configured("stores")) {
      if (included.has(row.id)) continue;
      const item = row.values.storeItemId;
      records.push({ ...row, filterId: item,
        cells: [formattedDate(row.date), choices.get(item) ?? "Historical store item",
          row.values.used === "Yes" ? "Used" : row.values.used === "No" ? "Not used" : "—"] });
    }
    return table(["Date", "Item", "Usage"], records.sort(descending), namedOptions([
      ...records.map(row => ({ id: row.filterId ?? "", name: String(row.cells[1]) })),
      ...[...choices].map(([id, name]) => ({ id, name })),
    ]));
  }

  if (id === "issues") {
    const entries: ReportRecord[] = scoped(db.issues).map(row => ({
      ...row, cells: [formattedDate(row.date), row.title, row.status], search: [row.description, row.reportedBy, row.assignedToName],
      filterId: row.status === "Resolved" ? "Resolved" : "Open",
    }));
    const combined = byId(entries);
    for (const row of configured(id)) combined.set(row.id, {
      ...row, cells: [formattedDate(row.date), textValue(row.values.title), textValue(row.values.status)],
      search: [row.values.description, row.values.reportedBy], filterId: row.values.status === "Resolved" ? "Resolved" : "Open",
    });
    return table(["Date", "Issue", "Status"], [...combined.values()].sort(descending),
      ["Open", "Resolved"].map(label => ({ id: label, label })));
  }

  if (id === "concrete") {
    const entries = scoped(db.concrete);
    return table(["Date", "Quantity", "Area", "Grade", "Pour location"], entries.map(row => ({
      ...row, filterId: row.area, cells: [formattedDate(row.date), `${numericCell(row.quantity)} m³`, row.area, textValue(row.grade), textValue(row.pourLocation)],
      search: [row.notes], measures: measure("Concrete consumed", row.quantity, "m³"),
    })).sort(descending), [...new Set(entries.map(row => row.area))].map(label => ({ id: label, label })));
  }

  if (id === "work-activity-types") {
    return table(["Activity", "Default unit", "Status"], scoped(db.workActivities)
      .toSorted((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
      .map(row => ({ ...row, date: "", cells: [row.name, textValue(row.defaultUnit), row.status] })));
  }

  if (id === "work") {
    const activities = new Map(scoped(db.workActivities).map(row => [row.id, row.name]));
    const logs: ReportRecord[] = scoped(projectVersionedEntries(db).workLogs).map(row => ({
      ...row, filterId: row.activityId,
      cells: [formattedDate(row.date), activities.get(row.activityId) ?? "Unavailable", textValue(row.location),
        row.quantity === null ? "—" : `${numericCell(row.quantity)} ${row.unit}`.trim(), row.status, row.description],
      search: [row.notes], measures: measure("Quantity", row.quantity, row.unit),
    }));
    const report = table(["Date", "Activity", "Location", "Quantity", "Status", "Description"], logs.sort(descending),
      namedOptions([...activities].map(([id, name]) => ({ id, name }))));
    report.tables.push(...earlierFields(configured(id), logs, row => row.values.activityId));
    return report;
  }

  if (id === "earlier-work-sheets") {
    return table(["Date", "Work item", "Quantity executed", "Unit", "Remarks"], configured("work-log").map(row => ({
      ...row, cells: [formattedDate(row.date), textValue(row.values.description), numericCell(row.values.quantity),
        textValue(row.values.unit), textValue(row.values.remarks)],
      measures: measure("Quantity executed", numericValue(row.values.quantity), row.values.unit),
    })).sort(descending));
  }

  if (id === "materials" || Object.values(materialMetricIds).some(metric => metric === id)) {
    const multi = id === "materials";
    const materialRecord = (row: { id: string; date: string; createdAt: string }, label: string, type: string, quantity: number | null, unit: string,
      search: ReportRecord["search"]): ReportRecord => ({
      id: row.id, date: row.date, createdAt: row.createdAt,
      cells: [formattedDate(row.date), ...(multi ? [label] : []), textValue(type), numericCell(quantity), textValue(unit)],
      search, measures: type === "Received" || type === "Consumed" ? measure(multi ? `${label} · ${type}` : type, quantity, unit) : [],
    });
    const records = scoped(db.transactions).flatMap(row => {
      const metric = materialMetricIds[row.material];
      if (!(id === metric || multi && canView(metric))) return [];
      const unit = row.trackingDefinition ? recordDefinition(row, defaultMetricConfiguration(db, projectId, metric))
        .parameters.find(field => field.id === "quantity")?.unit ?? "" : units[row.material];
      return [materialRecord(row, defaultMetricLabel(db, projectId, metric), row.type, row.quantity, unit,
        [row.supplier, row.reference, row.area, row.notes])];
    });
    const combined = byId(records);
    for (const row of scoped(db.defaultTrackingEntries)) {
      if (!Object.values(materialMetricIds).some(metric => metric === row.metricId) ||
          !(row.metricId === id || multi && canView(row.metricId))) continue;
      const { type, quantity, supplier, reference, area, notes } = row.values;
      const unit = row.definition.parameters.find(field => field.id === "quantity")?.unit ?? "";
      combined.set(row.id, materialRecord(row, row.definition.name, type, numericValue(quantity), unit, [supplier, reference, area, notes]));
    }
    return table(["Date", ...(multi ? ["Material"] : []), "Type", "Quantity", "Unit"], [...combined.values()].sort(descending));
  }

  const definition = scoped(db.customTrackingDefinitions).find(row => id === `custom:${row.id}`);
  if (!definition) return { tables: [] };
  const entries = scoped(db.customTrackingEntries).filter(row =>
    row.definitionId === definition.id && inRange(row.date, range.from, range.to));
  if (isCustomMaterial(db, definition)) {
    return table(["Date", "Type", "Quantity", "Unit"], entries.filter(row => !row.archivedAt).map(row => {
      const { type, quantity, supplier, reference, notes } = entryParameterValues(row);
      const unit = materialEntryUnit(row, definition);
      return { ...row, cells: [formattedDate(row.date), textValue(type), numericCell(quantity), textValue(unit)],
        search: [supplier, reference, notes], measures: type === "Received" || type === "Consumed" ? measure(type, numericValue(quantity), unit) : [] };
    }).sort(descending));
  }
  const columns = recordFieldColumns(definition, entries);
  return table(["Date", ...columns.map(column => column.heading)], entries.map(row => {
    const measures: ReportMeasure[] = [];
    const values = columns.map(column => {
      const field = column.parameter;
      const value = recordedFieldValue(row, definition, column);
      if (value === undefined) return "—";
      if (field.dataType === "dropdown")
        return dropdownFieldLabel(db, projectId, field, value, viewIds) ?? "Unavailable selection";
      if (field.dataType === "date") return formattedDate(value);
      if (field.dataType === "number") {
        const quantity = numericValue(value);
        if (quantity !== null && field.showOnDashboard)
          measures.push({ key: field.id, label: field.name, quantity, unit: field.unit });
        return numericCell(quantity);
      }
      return value;
    });
    return { ...row, cells: [formattedDate(row.date) + (row.archivedAt ? " · Archived" : ""), ...values], measures };
  }).sort(descending));
}
