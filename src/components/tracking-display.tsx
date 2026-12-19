"use client";
import { createContext, useContext } from "react";
import type { Database } from "@/lib/models";
import {
  coreParameters,
  defaultExtraParameters,
  defaultMetricConfiguration,
  defaultMetricForRecord,
  defaultTrackingCatalog,
  type DefaultMetricId,
  type TrackingValues,
} from "@/lib/default-tracking";
import {
  siteTrackingWorkspace,
  trackingItems,
  type DefaultMetricOverride,
} from "@/lib/tracking-workspace";
import { recordDefinition } from "@/lib/versioned-tracking";
import { displayDate, number } from "@/lib/format";
import { labourRegisterLabel } from "@/lib/register-links";

// Keep the stored tracking name and site-specific titles intact.
const labourMetric = trackingItems.find(item => item.id === "labour")!;
export function registerDisplayLabel(id: string | undefined, label: string) {
  return id === labourMetric.id && label === labourMetric.label ? labourRegisterLabel : label;
}

type Display = {
  config: DefaultMetricOverride;
  overridden: boolean;
  originalName: string;
};
const LegacyHistoryContext=createContext(false);
export const useLegacyHistory=()=>useContext(LegacyHistoryContext);
export function LegacyHistoryProvider({children}:{children:React.ReactNode}){return <LegacyHistoryContext.Provider value={true}>{children}</LegacyHistoryContext.Provider>;}
export function TrackingDefinitionProvider({config,children}:{config:DefaultMetricOverride;children:React.ReactNode}){return <TrackingDisplayContext.Provider value={{config,overridden:true,originalName:trackingItems.find(item=>item.id===config.id)!.label}}>{children}</TrackingDisplayContext.Provider>;}
const TrackingDisplayContext = createContext<Display | null>(null);
export function TrackingDisplayProvider({
  db,
  projectId,
  path,
  children,
}: {
  db: Database;
  projectId: string;
  path: string;
  children: React.ReactNode;
}) {
  const item = trackingItems.find(
    (row) => row.href === path && !("retired" in row),
  );
  const config = item
    ? defaultMetricConfiguration(db, projectId, item.id as DefaultMetricId)
    : null;
  const overridden =
    !!item &&
    !!siteTrackingWorkspace(db, projectId).defaultMetricOverrides?.some(
      (row) => row.id === item.id,
    );
  return (
    <TrackingDisplayContext.Provider
      value={config ? { config, overridden, originalName: item!.label } : null}
    >
      {children}
    </TrackingDisplayContext.Provider>
  );
}
export const useTrackingDisplay = () => useContext(TrackingDisplayContext);
export function renameTrackingText(display: Display | null, text: string) {
  if (!display?.overridden || display.config.name === display.originalName)
    return text;
  const singular: Record<string, string[]> = {
    machinery: ["Machine"],
    diesel: ["Diesel Entry"],
    employees: ["Employee"],
    "non-technical-employees": ["Employee"],
    labour: ["Labour Count / Day"],
    steel: ["Steel Entry"],
    cement: ["Cement Entry"],
    "fine-aggregate": ["Fine Aggregate Entry"],
    "coarse-aggregate": ["Coarse Aggregate Entry"],
    work: ["Work Entry"],
    stores: ["Store Usage", "Store Item"],
    accounts: ["Expense"],
    issues: ["Site Issue"],
  };
  for (const name of [
    display.originalName,
    ...(singular[display.config.id] ?? []),
  ]) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(escaped, "i").test(text))
      return text.replace(new RegExp(escaped, "gi"), display.config.name);
  }
  return text;
}
const aliases: Record<string, string> = {
  machine: "name",
  identification: "identification",
  reference: "reference",
  employee: "employeeId",
  activity: "activityId",
  location: "location",
  amount: "amount",
  unit: "unit",
  quantity: "quantity",
  type: "type",
  status: "status",
  present: "status",
  date: "date",
  attendancedate: "date",
};
const normalized = (text: string) =>
  text
    .replace(/\([^)]*\)/g, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase();
export function trackingFieldLabel(display: Display | null, label: string) {
  if (!display?.overridden) return label;
  const core =
    coreParameters(display.config.id as DefaultMetricId).find((p) =>
      [normalized(p.name), normalized(p.id)].includes(normalized(label)),
    ) ??
    coreParameters(display.config.id as DefaultMetricId).find(
      (p) => p.id === aliases[normalized(label)],
    );
  if (!core) return label;
  const p = display.config.parameters.find((p) => p.id === core.id);
  if (!p || p.name === core.name) return label;
  const suffix = label.match(/\s*\([^)]*\)$/)?.[0] ?? "";
  return p.name + (suffix && !p.name.endsWith(suffix.trim()) ? suffix : "");
}
export function TrackingFieldLabel({ label }: { label: string }) {
  return <>{trackingFieldLabel(useTrackingDisplay(), label)}</>;
}
export function defaultRecordSupports(
  display: Display | null,
  row: Record<string, unknown>,
) {
  if (!display) return false;
  const id = display.config.id as DefaultMetricId,
    collection = defaultTrackingCatalog[id].collection;
  return (
    (!(collection === "workLogs" || collection === "storeUsage") ||
      "date" in row) &&
    defaultMetricForRecord(
      collection as keyof Omit<Database, "version">,
      row,
    ) === id
  );
}
export function defaultTrackingValue(
  value: string | undefined,
  type: string,
  unit: string,
) {
  if (!value?.trim()) return "—";
  return type === "date"
    ? displayDate(value)
    : type === "number"
      ? `${number(Number(value))}${unit ? ` ${unit}` : ""}`
      : value;
}
export function trackingRecordSummary(display: Display | null, record: { trackingValues?: TrackingValues; trackingDefinition?: unknown }) {
  if (!display || !defaultRecordSupports(display, record as Record<string, unknown>)) return "";
  return defaultExtraParameters(recordDefinition(record, display.config))
    .map(p => `${p.name}: ${defaultTrackingValue(record.trackingValues?.[p.id], p.dataType, p.unit)}`).join(" · ");
}
export function TrackingRecordValues({
  record,
  details = false,
}: {
  record: { trackingValues?: TrackingValues; trackingDefinition?:unknown };
  details?: boolean;
}) {
  const display = useTrackingDisplay();
  if (
    !display ||
    !defaultRecordSupports(display, record as Record<string, unknown>)
  )
    return null;
  const parameters = defaultExtraParameters(recordDefinition(record,display.config));
  if (details)
    return (
      <>
        {parameters.map((p) => (
          <div key={p.id}>
            <dt>
              {p.name}
              {p.unit ? ` (${p.unit})` : ""}
            </dt>
            <dd>
              {defaultTrackingValue(
                record.trackingValues?.[p.id],
                p.dataType,
                "",
              )}
            </dd>
          </div>
        ))}
      </>
    );
  return <span>{trackingRecordSummary(display, record)}</span>;
}

export function RecordDefinitionBoundary({record,children}:{record:object;children:React.ReactNode}){const display=useTrackingDisplay();return display?<TrackingDefinitionProvider config={recordDefinition(record,display.config)}>{children}</TrackingDefinitionProvider>:children;}
