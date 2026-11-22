import { Database, RecordFor } from "@/lib/models";
import { displayDate, number } from "@/lib/format";
import { Badge } from "./ui";
import { CloudMediaImage } from "./cloud-media";
export type OperationKind =
  | "storeItems"
  | "storeUsage"
  | "workActivities"
  | "workLogs"
  | "issues"
  | "concrete";
export type OperationRecord = RecordFor<OperationKind>;
export const operationTitles: Record<OperationKind, [string, string, string]> =
  {
    storeItems: [
      "Store Inventory",
      "Manage equipment owned by this site. Daily usage never reduces ownership.",
      "Store Item",
    ],
    storeUsage: [
      "Daily Store Usage",
      "Record which reusable equipment was used on site.",
      "Store Usage",
    ],
    workActivities: [
      "Work Activity Types",
      "Configure the kinds of work recorded on this site.",
      "Activity Type",
    ],
    workLogs: [
      "Daily Work",
      "Record the construction work completed or underway on site.",
      "Work Entry",
    ],
    issues: [
      "Site issues",
      "Report site problems and keep their resolution up to date.",
      "Site Issue",
    ],
    concrete: [
      "Concrete Consumption",
      "Track concrete poured by area, grade and location in m³.",
      "Concrete Entry",
    ],
  };
export function relationName(db: Database, key: string, value: string, projectId?: string) {
  const rows =
    key === "storeItemId"
      ? db.storeItems
      : key === "activityId"
        ? db.workActivities
        : key === "categoryId"
          ? db.accountCategories
          : key === "machineId"
            ? db.machines
            : key === "employeeId" ? db.employees : [];
  const found = rows.find((r) => r.id === value && (!projectId || r.projectId === projectId));
  return found
    ? found.name +
        ("specification" in found && found.specification
          ? ` · ${found.specification}`
          : "")
    : projectId && value ? "Saved selection unavailable" : value || "—";
}
export function storeUsageQuantity(db: Database, quantity: string, storeItemId: string) {
  if (quantity === "") return "—";
  const unit = db.storeItems.find((item) => item.id === storeItemId)?.unit;
  return `${number(Number(quantity))}${unit ? ` ${unit}` : ""}`;
}
export function operationColumns(
  kind: OperationKind,
  db: Database,
  preview: (src: string) => void,
) {
  const text = (key: string, row: OperationRecord): string =>
    String((row as unknown as Record<string, unknown>)[key] ?? "");
  const col = (
    title: string,
    key: string,
    format?: (v: string, row: OperationRecord) => React.ReactNode,
  ) => ({
    title,
    className: ["quantity", "totalQuantity"].includes(key) ? "numeric-column" :
      key === "unit" || key === "defaultUnit" ? "work-unit" : undefined,
    render: (r: OperationRecord) =>
      format ? format(text(key, r), r) : text(key, r) || "—",
  });
  const date = col("Date", "date", (v) => displayDate(v));
  const status = col("Status", "status", (v) => <Badge>{v}</Badge>);
  const quantity = col("Quantity", "quantity", (v) =>
    v ? <strong>{number(Number(v))}</strong> : "—",
  );
  const photo = col("Photo", "photo", (v) =>
    v ? (
      <button
        className="photo-button"
        aria-label="Preview photo"
        onClick={() => preview(v)}
      >
        <CloudMediaImage path={v} alt="Attachment" />
      </button>
    ) : (
      "—"
    ),
  );
  if (kind === "storeItems")
    return [
      col("Item", "name"),
      col("Specification", "specification"),
      col("Owned", "totalQuantity", (v) => <strong>{number(Number(v))}</strong>),
      col("Unit", "unit"),
      status,
    ];
  if (kind === "storeUsage")
    return [
      date,
      col("Item", "storeItemId", (v) => relationName(db, "storeItemId", v)),
      col("Used", "used"),
      col("Quantity used", "quantity", (v, r) => storeUsageQuantity(db, v, text("storeItemId", r))),
      col("Team", "team"),
      col("Area", "workArea"),
    ];
  if (kind === "workActivities")
    return [
      col("Activity", "name"),
      col("Default unit", "defaultUnit"),
      status,
    ];
  if (kind === "workLogs")
    return [
      date,
      col("Activity", "activityId", (v) => relationName(db, "activityId", v)),
      col("Location", "location"),
      quantity,
      col("Unit", "unit"),
      status,
      col("Description", "description", (v) => (
        <span className="truncate-note">{v}</span>
      )),
    ];
  if (kind === "concrete")
    return [
      date,
      col("Concrete", "quantity", (v) => <><strong>{number(Number(v))}</strong>{" "}<span className="work-unit">m³</span></>),
      col("Consumption area", "area"),
      col("Grade", "grade"),
      col("Pour location", "pourLocation"),
    ];
  return [
    date,
    col("Issue", "title"),
    col("Type", "type"),
    col("Severity", "severity", (v) => <Badge>{v}</Badge>),
    status,
    col("Location", "location"),
    photo,
  ];
}
