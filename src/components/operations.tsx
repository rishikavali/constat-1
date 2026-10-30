"use client";
import { SmartSelect } from "./smart-select";
import { useTabMotion } from "./interaction-motion";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { RecordFor } from "@/lib/models";
import { fields } from "./form-fields";
import { inRange, today, number, money, displayDate } from "@/lib/format";
import { operationsStatistics } from "@/lib/operations-statistics";
import { canWrite } from "@/lib/permissions";
import { useStore } from "./store";
import {
  Button,
  Confirm,
  Modal,
  PageHeading,
  SearchInput,
  Stat,
  Table,
} from "./ui";
import { DateRange } from "./filters";
import { RecordForm } from "./record-form";
import { RecordDefinitionBoundary, useLegacyHistory, TrackingFieldLabel, TrackingRecordValues } from "./tracking-display";
import { RowActions } from "./records";
import {
  OperationKind,
  OperationRecord,
  operationTitles,
  operationColumns,
  relationName,
} from "./operation-config";
import { OperationChart } from "./operation-charts";
import { CloudMediaImage } from "./cloud-media";
export function OperationsModule({
  module,
  projectId,
  companyId,
  expensesOnly = false,
}: {
  module: "stores" | "work" | "accounts" | "issues" | "concrete";
  expensesOnly?: boolean;
  projectId: string;
  companyId: string;
}) {
  const tabs: { key: OperationKind; label: string }[] =
    module === "stores"
      ? [
          { key: "storeUsage", label: "Daily usage" },
          { key: "storeItems", label: "Inventory" },
        ]
      : module === "work"
        ? [
            { key: "workLogs", label: "Work log" },
            { key: "workActivities", label: "Activity types" },
          ]
        : module === "accounts"
          ? [
              { key: "accounts", label: expensesOnly ? "Expenses" : "Entries" },
              { key: "accountCategories", label: "Categories" },
            ]
          : [{ key: module, label: module }];
  const [tab, setTab] = useState<OperationKind>(tabs[0].key);
  const tabsRef = useTabMotion(tab);
  return (
    <>
      {tabs.length > 1 && (
        <div
          ref={tabsRef}
          className="module-tabs"
          role="tablist"
          aria-label={`${module} sections`}
        >
          <span className="tab-motion-indicator" aria-hidden="true" />
          {tabs.map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={tab === t.key}
              className={tab === t.key ? "selected" : ""}
              onClick={() => setTab(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      <div className="tab-motion-body"><Suspense fallback={<p role="status">Loading records…</p>}>
        <OperationsPage
          key={`${projectId}:${tab}:${expensesOnly}`}
          expensesOnly={expensesOnly && tab === "accounts"}
          kind={tab}
          projectId={projectId}
          companyId={companyId}
        />
      </Suspense></div>
    </>
  );
}
function OperationsPage({
  kind,
  projectId,
  companyId,
  expensesOnly = false,
}: {
  kind: OperationKind;
  expensesOnly?: boolean;
  projectId: string;
  companyId: string;
}) {
  const { db, role, readOnly, deleteOperationalRecord, initializeAccountCategories } =
    useStore();
  const legacyOnly=useLegacyHistory();
  const [search, setSearch] = useState(""),
    [from, setFrom] = useState(expensesOnly ? today() : ""),
    [to, setTo] = useState(expensesOnly ? today() : "");
  const [filter, setFilter] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<OperationRecord | "new" | null>(null),
    [view, setView] = useState<OperationRecord | null>(null),
    [deleting, setDeleting] = useState<OperationRecord | null>(null),
    [photo, setPhoto] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [initializeBusy, setInitializeBusy] = useState(false);
  const master = ["storeItems", "workActivities", "accountCategories"].includes(
    kind,
  );
  const writable = !readOnly && canWrite(role, kind);
  const [title, description, singular] = expensesOnly
    ? [
        "Daily Expenses",
        "Record expenses by date, description and amount in rupees.",
        "Expense",
      ]
    : operationTitles[kind];
  const all = db[kind].filter(
    (r) => r.projectId === projectId,
  ) as OperationRecord[];
  const requestedIssueId = useSearchParams().get("issue");
  const [dismissedIssueId, setDismissedIssueId] = useState<string | null>(null);
  // Resolve the link only against the selected site's already-loaded records.
  const linkedIssue =
    kind === "issues" && requestedIssueId !== dismissedIssueId
      ? (all.find((row) => row.id === requestedIssueId) ?? null)
      : null;
  const displayedView = view ?? linkedIssue;
  const value = (row: OperationRecord, key: string) =>
    String((row as unknown as Record<string, unknown>)[key] ?? "");
  const rows = all
    .filter((r) => !expensesOnly || ("type" in r && r.type === "Expense"))
    .filter((r) => !("date" in r) || inRange(r.date, from, to))
    .filter((r) =>
      Object.entries(filter).every(([k, v]) => !v || value(r, k) === v),
    )
    .filter(
      (r) =>
        !search ||
        Object.entries(r)
          .filter(([k]) => !["photo", "projectId", "id"].includes(k))
          .some(([k, v]) =>
            (k.endsWith("Id") ? relationName(db, k, String(v)) : String(v))
              .toLowerCase()
              .includes(search.toLowerCase()),
          ),
    )
    .sort(
      (a, b) =>
        value(b, "date").localeCompare(value(a, "date")) ||
        b.createdAt.localeCompare(a.createdAt),
    );
  const filteredDb = { ...db, [kind]: rows };
  const s = operationsStatistics(filteredDb, projectId, from, to);
  const nowStats = operationsStatistics(db, projectId, today(), today());
  const filterKeys =
    kind === "storeUsage"
      ? ["storeItemId", "used"]
      : kind === "workLogs"
        ? ["activityId", "status"]
        : kind === "accounts"
          ? expensesOnly
            ? ["categoryId", "paymentMode"]
            : ["type", "categoryId", "paymentMode"]
          : kind === "issues"
            ? ["type", "severity", "status"]
            : kind === "concrete"
              ? ["area"]
              : ["status"];
  const columns = operationColumns(kind, db, setPhoto);
  columns.push({
    title: "Actions",
    render: (r) => (
      <RowActions
        record={r}
        onView={() => setView(r)}
        onEdit={writable ? () => setEditing(r) : undefined}
        onDelete={writable ? () => setDeleting(r) : undefined}
      />
    ),
  });
  async function initialize() {
    if (initializeBusy) return;
    setInitializeBusy(true);
    try {
      await initializeAccountCategories();
      toast.success("Default account categories are ready.");
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Unable to configure defaults.",
      );
    } finally {
      setInitializeBusy(false);
    }
  }
  return (
    <>
      <PageHeading
        title={title}
        description={description}
        action={
          writable && (
            <Button disabled={legacyOnly && !master} onClick={() => setEditing("new")}>
              <Plus size={16} />
              Add {singular}
            </Button>
          )
        }
      />
      {kind === "accounts" && !expensesOnly && (
        <p className="period-summary">
          <Link href="/accounts">Back to Daily Expenses</Link>
        </p>
      )}
      {master && !writable && (
        <p className="info-note">
          Employee view: inventory and configuration are read-only. Use the
          daily entry tab to record site activity.
        </p>
      )}
      {!all.length &&
        writable &&
        ["workActivities", "accountCategories"].includes(kind) && (
          <div className="info-note">
            <Button
              variant="secondary"
              onClick={() => void initialize()}
              disabled={initializeBusy}
            >
              {initializeBusy ? "Loading…" : "Load default categories"}
            </Button>
            <p>You can also create custom entries.</p>
          </div>
        )}
      {kind === "storeUsage" && (
        <div className="stats-grid four">
          <Stat
            label="Store items"
            value={s.storeItems}
            detail="Owned inventory · all items"
          />
          <Stat
            label="Used today"
            value={nowStats.used}
            detail="Equipment marked Yes today"
          />
          <Stat
            label="Not used today"
            value={nowStats.notUsed}
            detail="Explicitly marked No today"
          />
          <Stat
            label="Usage records"
            value={rows.length}
            detail="Matching filters"
          />
        </div>
      )}
      {kind === "workLogs" && (
        <div className="stats-grid three">
          <Stat
            label="Activities"
            value={s.activities}
            detail="Matching filters"
          />
          <Stat label="Completed" value={s.completed} />
          <Stat label="Ongoing" value={s.ongoing} />
        </div>
      )}
      {expensesOnly && (
        <>
          <p className="period-summary">
            <Link href="/accounts/history">
              Account history, including earlier receipts
            </Link>
          </p>
          {!db.accountCategories.some(
            (row) => row.projectId === projectId && row.status === "Active",
          ) && (
            <div className="info-note">
              <p>
                The site owner needs to configure expense categories before the
                first entry.
              </p>
              {!readOnly && role === "Super Admin" && (
                <Button
                  variant="secondary"
                  disabled={initializeBusy}
                  onClick={() => void initialize()}
                >
                  {initializeBusy ? "Loading…" : "Load default categories"}
                </Button>
              )}
            </div>
          )}
        </>
      )}
      {expensesOnly && (
        <div className="stats-grid">
          <Stat
            label="Total expenses for selected day"
            value={money(s.expenses)}
            detail={displayDate(from)}
          />
        </div>
      )}
      {kind === "accounts" && !expensesOnly && (
        <>
          <div className="stats-grid three">
            <Stat
              label="Expenses"
              value={money(s.expenses)}
              detail="Matching filters"
            />
            <Stat
              label="Receipts"
              value={money(s.receipts)}
              detail="Matching filters"
            />
            <Stat
              label="Net cash movement"
              value={money(s.net)}
              detail="Receipts − expenses"
            />
          </div>
          <p className="period-summary">
            Today: expenses {money(nowStats.expenses)} · receipts{" "}
            {money(nowStats.receipts)}. This month: expenses{" "}
            {money(nowStats.monthlyExpenses)} · receipts{" "}
            {money(nowStats.monthlyReceipts)}.
          </p>
        </>
      )}
      {kind === "issues" && (
        <div className="stats-grid four">
          <Stat label="Open issues" value={s.open} detail="Matching filters" />
          <Stat label="Critical unresolved" value={s.critical} />
          <Stat label="High unresolved" value={s.high} />
          <Stat
            label="Resolved issues"
            value={
              rows.filter((r) => "status" in r && r.status === "Resolved")
                .length
            }
          />
        </div>
      )}
      {kind === "concrete" && (
        <div className="stats-grid three">
          <Stat
            label="Concrete consumed"
            value={`${number(s.concrete)} m³`}
            detail="Matching filters"
          />
          <Stat
            label="Concrete today"
            value={`${number(nowStats.concrete)} m³`}
          />
          <Stat
            label="Concrete this month"
            value={`${number(nowStats.monthlyConcrete)} m³`}
          />
        </div>
      )}
      <div className={`filters ${expensesOnly ? "expenses-filters" : ""}`}>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={`Search ${title.toLowerCase()}…`}
        />
        {filterKeys.map((key) => {
          const f = fields[kind]?.find((f) => f.key === key);
          const options = f?.options ?? [
            ...new Set(all.map((r) => value(r, key)).filter(Boolean)),
          ];
          return (
            <SmartSelect
              key={key}
              aria-label={`Filter ${f?.label ?? key}`}
              value={filter[key] ?? ""}
              onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}
            >
              <option value="">All {f?.label.toLowerCase() ?? key}</option>
              {options.map((o) => (
                <option key={o} value={o}>
                  {key.endsWith("Id") ? relationName(db, key, o) : o}
                </option>
              ))}
            </SmartSelect>
          );
        })}
        {expensesOnly ? (
          <label className="inline-field">
            Expense date
            <input
              aria-label="Expense date"
              type="date"
              required
              value={from}
              onChange={(event) => {
                if (event.target.value) {
                  setFrom(event.target.value);
                  setTo(event.target.value);
                }
              }}
            />
          </label>
        ) : (
          !master && (
            <DateRange
              from={from}
              to={to}
              onChange={(a, b) => {
                setFrom(a);
                setTo(b);
              }}
            />
          )
        )}
      </div>
      {from && to && from > to && (
        <p className="error-message">
          The start date must be before the end date.
        </p>
      )}
      <Table
        key={`${search}-${from}-${to}-${JSON.stringify(filter)}`}
        rows={rows}
        columns={columns}
        empty={`No ${title.toLowerCase()} records found.`}
        action={
          writable && (
            <Button disabled={legacyOnly && !master} onClick={() => setEditing("new")}>Add {singular}</Button>
          )
        }
      />
      {kind === "concrete" && (
        <div className="charts-grid">
          <OperationChart
            title="Concrete by consumption area"
            data={s.areas}
            nameKey="area"
            dataKey="concrete"
            unit="m³"
            dateAxis={false}
          />
          <div className="panel breakdown-list">
            <h2>Consumption breakdown</h2>
            {s.areas.map((r) => (
              <p key={r.area}>
                <span>{r.area}</span>
                <strong>{number(r.concrete)} m³</strong>
              </p>
            ))}
          </div>
        </div>
      )}
      {kind === "workLogs" && (
        <div className="charts-grid">
          <OperationChart
            title="Work activities by date"
            data={s.trend}
            dataKey="activities"
          />
          <div className="panel breakdown-list">
            <h2>Work quantities</h2>
            {s.workQuantities.length ? (
              s.workQuantities.map((r) => (
                <p key={r.label}>
                  <span>{r.label}</span>
                  <strong>{number(r.quantity)}</strong>
                </p>
              ))
            ) : (
              <p>No measured work in this period.</p>
            )}
          </div>
        </div>
      )}
      {kind === "accounts" && !expensesOnly && (
        <div className="charts-grid">
          <OperationChart
            title="Daily site expenses"
            data={s.trend}
            dataKey="expenses"
            unit="₹"
          />
        </div>
      )}
      {kind === "storeUsage" && (
        <div className="charts-grid">
          <OperationChart
            title="Equipment usage by date"
            data={s.trend}
            dataKey="usage"
          />
          <div className="panel breakdown-list">
            <h2>Most used equipment</h2>
            {s.equipment.slice(0, 5).map((r) => (
              <p key={r.id}>
                <span>{r.name}</span>
                <strong>{r.days} days</strong>
              </p>
            ))}
            <small>
              Matching filters. Unmarked days are not counted as No.
            </small>
          </div>
        </div>
      )}
      {editing && (
        <RecordForm
          defaults={expensesOnly ? { type: "Expense", date: from } : undefined}
          lockedFields={expensesOnly ? ["type"] : []}
          collection={kind}
          record={
            editing === "new" ? undefined : (editing as RecordFor<typeof kind>)
          }
          projectId={projectId}
          companyId={companyId}
          title={`${editing === "new" ? "Add" : "Edit"} ${singular}`}
          onClose={() => setEditing(null)}
        />
      )}
      {displayedView && (
        <RecordDefinitionBoundary record={displayedView}><Modal
          open
          onClose={() => {
            setView(null);
            setDismissedIssueId(requestedIssueId);
          }}
          title={`${singular} details`}
          description="Saved details for this project."
        >
          <dl className="details">
            {"entryNumber" in displayedView && (
              <div>
                <dt>Entry number</dt>
                <dd>{displayedView.entryNumber}</dd>
              </div>
            )}
            {fields[kind]?.map((f) => {
              const v = value(displayedView, f.key);
              if (f.type === "photo")
                return v ? (
                  <div key={f.key}>
                    <dt><TrackingFieldLabel label={f.label}/></dt>
                    <dd>
                      <CloudMediaImage
                        className="large-photo"
                        path={v}
                        alt={f.label}
                      />
                    </dd>
                  </div>
                ) : null;
              return (
                <div key={f.key}>
                  <dt><TrackingFieldLabel label={f.label}/></dt>
                  <dd>
                    {f.key.endsWith("Id")
                      ? relationName(db, f.key, v)
                      : f.type === "date" && v
                        ? displayDate(v)
                        : v || "—"}
                  </dd>
                </div>
              );
            })}
            <TrackingRecordValues record={displayedView} details/>
          </dl>
        </Modal></RecordDefinitionBoundary>
      )}
      {photo && (
        <Modal
          open
          onClose={() => setPhoto("")}
          title="Photo preview"
          description="Saved attachment."
        >
          <CloudMediaImage
            className="large-photo"
            path={photo}
            alt="Record attachment"
          />
        </Modal>
      )}
      <Confirm
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${singular.toLowerCase()}?`}
        description="This permanently removes the record and recalculates statistics. Referenced inventory and configuration cannot be deleted."
        busy={deleteBusy}
        onConfirm={() =>
          void (async () => {
            if (!deleting || deleteBusy) return;
            setDeleteBusy(true);
            try {
              await deleteOperationalRecord(kind, deleting.id);
              setDeleting(null);
              toast.success("Record deleted.");
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "Could not delete.");
            } finally {
              setDeleteBusy(false);
            }
          })()
        }
      />
    </>
  );
}
