import type { Database } from "./models";
import type { CloudDomain } from "./supabase/operations";
import { collectionDomain } from "./supabase/operations";
import { customMetricSummaries, metricParameters } from "./custom-tracking";
import {
  defaultMetricConfiguration,
  defaultMetricRecords,
  materialMetricIds,
  defaultTrackingCatalog,
  type DefaultMetricId,
} from "./default-tracking";
import { inRange } from "./format";
import { kolkataDay } from "./dashboard-date-range";
import { statistics } from "./statistics";
import { operationsStatistics } from "./operations-statistics";
import {
  configuredMaterialInventory,
  legacyMetricRecords,
  projectVersionedEntries,
  recordedMaterialStock,
  versionedNumericSummaries,
} from "./versioned-tracking";
import { visibleTrackingGroups } from "./tracking-group-navigation";
import { visibleWorkItems } from "./work-item-selection";
import { customMaterialStock, isCustomMaterial } from "./custom-material";

export type GroupMetric = ReturnType<
  typeof visibleTrackingGroups
>[number]["items"][number];
export type MetricStatistic = {
  key: string;
  fieldId?: string;
  label: string;
  unit: string;
  value: number | null;
};

export function activeGroupMetrics(db: Database, items: GroupMetric[]) {
  return items.filter(
    (item) =>
      !item.id.startsWith("custom:") ||
      db.customTrackingDefinitions.some(
        (d) => `custom:${d.id}` === item.id && d.status === "Active",
      ),
  );
}

export function metricSummaryDomains(item: GroupMetric): CloudDomain[] {
  if (item.id.startsWith("custom:")) return ["customTracking"];
  if (item.id === "daily-machinery-usage") return ["customTracking"];
  const collection =
    defaultTrackingCatalog[item.id as DefaultMetricId].collection;
  const domain =
    collection === "machines"
      ? "machinery"
      : collection === "attendance"
        ? "workforce"
        : collectionDomain[collection as keyof typeof collectionDomain];
  return domain ? ["customTracking", domain] : ["customTracking"];
}

/** Period movement and closing stock intentionally use different date windows. */
export function materialClosingStock(db: Database, site: string, item: GroupMetric, end: string, minimum: string | null) {
  if (!end || (minimum && end < minimum)) return [];
  const definition = item.id.startsWith("custom:") ? db.customTrackingDefinitions.find(row =>
    row.projectId === site && row.id === item.id.slice(7)) : undefined;
  const builtIn = Object.values(materialMetricIds).find(id => id === item.id);
  const fields = definition && isCustomMaterial(db, definition) ? definition.parameters
    : builtIn ? defaultMetricConfiguration(db, site, builtIn).parameters : undefined;
  const quantity = fields?.find(field => field.id === "quantity" && field.dataType === "number");
  const supportsStock = quantity && fields?.some(field => field.id === "type" && field.dataType === "text");
  if (!supportsStock) return [];
  const closing = definition ? customMaterialStock(db.customTrackingEntries, definition, "", end)
    : builtIn ? recordedMaterialStock(db, site, builtIn, end) : [];
  const units = new Set([quantity.unit, ...closing.map(row => row.unit)]);
  const byUnit = new Map(closing.map(row => [row.unit, row.available]));
  const newMaterial = definition && !db.customTrackingEntries.some(entry =>
    entry.projectId === site && entry.definitionId === definition.id && !entry.archivedAt);
  return [...units].map(unit => {
    const balance = byUnit.get(unit);
    return { unit, balance: balance !== undefined && balance >= -1e-6 ? Math.max(0, balance)
      : balance === undefined && newMaterial ? 0 : null };
  });
}

function recordDay(record: { createdAt: string; date?: unknown }) {
  return typeof record.date === "string"
    ? record.date
    : kolkataDay(new Date(record.createdAt));
}

// Call only for visible, permitted items. No new data source or write path is introduced.
export function groupMetricStatistics(
  db: Database,
  site: string,
  item: GroupMetric,
  from: string,
  to: string,
  viewMetricIds: readonly string[] | null = null,
) {
  if (item.id === "work-log") {
    const count = visibleWorkItems(db, site, viewMetricIds).length;
    return {
      values: [{ key: "active-work-items", label: "Active work items", unit: "", value: count }],
      count,
      latest: "",
      note: "",
    };
  }
  const within = (row: { createdAt: string; date?: unknown }) =>
    inRange(recordDay(row), from, to);
  const values: MetricStatistic[] = [];
  let dates: string[],
    note = "";
  if (item.id.startsWith("custom:")) {
    const id = item.id.slice(7);
    const definition = db.customTrackingDefinitions.find(
      (row) => row.projectId === site && row.id === id,
    );
    const fieldOrder = new Map(
      (definition ? metricParameters(definition) : []).map((field, index) => [field.id, index]),
    );
    const material = definition && isCustomMaterial(db, definition);
    dates = db.customTrackingEntries
      .filter((r) => r.projectId === site && r.definitionId === id && within(r) && (!material || !r.archivedAt))
      .map(recordDay);
    if (material) {
      if (!db.customTrackingEntries.some((row) => row.projectId === site && row.definitionId === id && !row.archivedAt))
        note = "No transactions yet.";
      for (const stock of customMaterialStock(db.customTrackingEntries, definition, from, to)) {
        values.push({ key: `received:${stock.unit}`, label: "Received", unit: stock.unit, value: stock.received });
        values.push({ key: `consumed:${stock.unit}`, label: "Consumed", unit: stock.unit, value: stock.consumed });
        values.push({ key: `net:${stock.unit}`, label: "Net movement", unit: stock.unit, value: stock.available });
      }
    } else for (const row of customMetricSummaries(db, site, from, to)
      .filter((result) => result.definition.id === id)
      .sort((a, b) =>
        (fieldOrder.get(a.parameterId) ?? Number.MAX_SAFE_INTEGER) -
        (fieldOrder.get(b.parameterId) ?? Number.MAX_SAFE_INTEGER),
      ))
      values.push({
        key: row.key,
        fieldId: row.parameterId,
        label: row.name,
        unit: row.unit,
        value: row.count ? row.total : null,
      });
  } else {
    const id = item.id as DefaultMetricId;
    const legacy = legacyMetricRecords(db, site, id).filter(within);
    const entries = db.defaultTrackingEntries.filter(
      (r) => r.projectId === site && r.metricId === id && within(r),
    );
    dates = [...legacy, ...entries].map(recordDay);
    const config = defaultMetricConfiguration(db, site, id);
    const projected = projectVersionedEntries(db);
    const compatible = defaultMetricRecords(projected, site, id).filter(within);
    const add = (key: string, label: string, value: number, unit = "") => {
      if (!compatible.length) return;
      values.push({
        key,
        label,
        unit,
        value,
      });
    };
    // Original calculations already exclude incompatible configuration versions.
    const stats = statistics(db, site, from, to);
    const operations = operationsStatistics(db, site, from, to);
    if (id === "diesel") {
      add("litres", "Diesel filled", stats.litres, "L");
      add("cost", "Fuel cost", stats.cost, "₹");
    } else if (id === "daily-machinery-usage") {
      if (entries.length) {
        values.push({ key: "used", label: "Machines used", unit: "", value: entries.filter(row => row.values.status === "Used").length });
        values.push({ key: "not-used", label: "Not used", unit: "", value: entries.filter(row => row.values.status === "Not used").length });
      }
    } else if (id === "attendance") {
      add("present", "Present", stats.present);
      add("absent", "Absent", stats.absent);
      add("percentage", "Attendance", stats.percentage, "%");
    } else if (id === "labour") {
      add("count", "Labour count", stats.labourers, "people");
    } else if (id === "accounts") {
      add("amount", "Total expenses", operations.expenses, "₹");
    } else if (id === "stores") {
      add("used", "Used entries", operations.used);
      add("notUsed", "Not used entries", operations.notUsed);
    } else if (id === "issues") {
      add("raised", "Issues recorded", operations.raised);
      // This card describes only issues recorded in the selected period.
      add(
        "unresolved",
        "Still unresolved",
        projected.issues.filter(
          (r) => r.projectId === site && within(r) && r.status !== "Resolved",
        ).length,
      );
    } else if (
      ["machinery", "employees", "non-technical-employees"].includes(id)
    ) {
      note = "Lists use the date each record was added (Asia/Kolkata).";
      add(
        "active",
        "Active records added",
        compatible.filter((r) => "status" in r && r.status === "Active").length,
      );
    } else if (
      ["steel", "cement", "fine-aggregate", "coarse-aggregate"].includes(id)
    ) {
      // Scope the existing unit-aware stock calculation to movement in this period.
      const periodDb = {
        ...db,
        transactions: db.transactions.filter(within),
        defaultTrackingEntries: db.defaultTrackingEntries.filter(within),
      };
      for (const stock of configuredMaterialInventory(periodDb, site).filter(
        (r) => materialMetricIds[r.material] === id,
      )) {
        for (const [key, label, value] of [
          ["received", "Received", stock.received],
          ["consumed", "Consumed", stock.consumed],
          ["net", "Net movement", stock.available],
        ] as const)
          values.push({
            key: `${key}:${stock.unit}`,
            label,
            unit: stock.unit,
            value: stock.count ? value : null,
          });
      }
      note =
        "Received, consumed and net movement in this period; units stay separate.";
    }
    if (
      compatible.length < dates.length &&
      !["steel", "cement", "fine-aggregate", "coarse-aggregate"].includes(id)
    )
      note =
        "Standard summaries include compatible records only. Configured totals retain each version’s units.";

    if (id === "daily-work-notes" && dates.length) values.push({ key: "daily-notes", label: "Daily notes", unit: "", value: dates.length });
    for (const row of versionedNumericSummaries(db, site, from, to).filter(
      (r) => r.key.startsWith(`default:${id}:`),
    )) {
      if (id === "work-log" || id === "daily-work-notes" || id === "daily-machinery-usage") continue;
      const fieldId = row.key.slice(`default:${id}:`.length).split(":")[0];
      // Avoid displaying the same native total twice, but retain historical units.
      if (
        values.some(
          (v) =>
            v.key === fieldId &&
            v.unit === row.unit &&
            v.value === (row.count ? row.total : null),
        )
      )
        continue;
      values.push({
        key: row.key,
        label: row.label.slice(config.name.length + 3),
        unit: row.unit,
        value: row.count ? row.total : null,
      });
    }
  }
  if (item.id === "daily-machinery-usage") dates = [...new Set(dates)];
  return {
    values,
    count: dates.length,
    latest: dates.sort().at(-1) ?? "",
    note,
  };
}
