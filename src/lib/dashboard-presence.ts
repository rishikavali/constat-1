import {
  projectVersionedEntries,
  recordedMaterialStock,
} from "./versioned-tracking";
import type { Database } from "./models";
import { inRange } from "./format";
import { quantityDecimals } from "./quantity-display";

// Presentation evidence only. Totals continue to come from the existing
// statistics functions; a missing entry is not inferred from its total.
export function dashboardPresence(
  db: Database,
  projectId: string,
  from: string,
  to: string,
) {
  db = projectVersionedEntries(db);
  const site = <T extends { projectId: string }>(rows: T[]) =>
    rows.filter((row) => row.projectId === projectId);
  const period = <T extends { projectId: string; date: string }>(rows: T[]) =>
    site(rows).filter((row) => inRange(row.date, from, to));
  const diesel = period(db.diesel);
  const attendance = period(db.attendance);
  const labour = period(db.labour);
  const transactions = site(db.transactions);
  const steel = period(db.transactions).filter(
    (row) => row.material === "Steel" && row.type === "Consumed",
  );
  const concrete = period(db.concrete);
  const accounts = period(db.accounts);
  return {
    hasRecords: [
      db.diesel,
      db.attendance,
      db.labour,
      db.transactions,
      db.storeUsage,
      db.workLogs,
      db.accounts,
      db.issues,
      db.concrete,
      db.customTrackingEntries,
      db.defaultTrackingEntries,
    ].some((rows) => rows.some((row) => row.projectId === projectId)),
    diesel: diesel.length > 0,
    dieselDecimals: diesel.reduce((max, row) => Math.max(max, quantityDecimals(row.litres)), 0),
    attendance: attendance.length > 0,
    labour: labour.length > 0,
    dieselDates: new Set(diesel.map((row) => row.date)),
    attendanceDates: new Set(attendance.map((row) => row.date)),
    labourDates: new Set(labour.map((row) => row.date)),
    materials: new Set([
      ...transactions.map((row) => row.material),
      ...(
        [
          ["steel", "Steel"],
          ["cement", "Cement"],
          ["fine-aggregate", "Fine Aggregate"],
          ["coarse-aggregate", "Coarse Aggregate"],
        ] as const
      )
        .filter(([id]) => recordedMaterialStock(db, projectId, id).length > 0)
        .map(([, name]) => name),
    ]),
    equipment: period(db.storeUsage).length > 0,
    work: period(db.workLogs).length > 0,
    accounts: accounts.length > 0,
    expenses: accounts.some((row) => row.type === "Expense"),
    issues: site(db.issues).length > 0, // Open issues are current, not date-filtered.
    steel: steel.length > 0,
    concrete: concrete.length > 0,
    steelAreas: new Set(steel.map((row) => row.area)),
    concreteAreas: new Set(concrete.map((row) => row.area)),
  };
}

export function dashboardTrend<
  T extends {
    date: string;
    litres: number;
    cost: number;
    present: number;
    absent: number;
    labour: number;
    workforce: number;
  },
>(trend: T[], presence: ReturnType<typeof dashboardPresence>) {
  return trend.map((row) => ({
    ...row,
    litres: presence.dieselDates.has(row.date) ? row.litres : null,
    cost: presence.dieselDates.has(row.date) ? row.cost : null,
    present: presence.attendanceDates.has(row.date) ? row.present : null,
    absent: presence.attendanceDates.has(row.date) ? row.absent : null,
    labour: presence.labourDates.has(row.date) ? row.labour : null,
    workforce:
      presence.attendanceDates.has(row.date) ||
      presence.labourDates.has(row.date)
        ? row.workforce
        : null,
  }));
}
