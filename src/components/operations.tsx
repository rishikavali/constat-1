"use client";
import { SmartSelect } from "./smart-select";
import { useTabMotion } from "./interaction-motion";
import { Suspense, useContext, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Paperclip, Plus, SlidersHorizontal } from "lucide-react";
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
import { openReportingPeriodSelector, ReportingDateRange, useReportingPeriod } from "./reporting-period";
import { viewableRecordCount } from "@/lib/record-list-state";
import { RecordForm } from "./record-form";
import { RecordDefinitionBoundary, useLegacyHistory, TrackingFieldLabel, TrackingRecordValues } from "./tracking-display";
import { RowActions } from "./records";
import {
  OperationKind,
  OperationRecord,
  operationTitles,
  operationColumns,
  relationName,
  storeUsageQuantity,
} from "./operation-config";
import { OperationChart } from "./operation-charts";
import { CloudMediaImage } from "./cloud-media";
import { CompactRecordActions } from "./compact-record-actions";
import { CompactRecordPeriod } from "./compact-record-period";
import { SiteReadOnlyContext } from "./site-read-only";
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
  const { trackingMetricIds, trackingViewMetricIds } = useStore();
  const siteReadOnly = useContext(SiteReadOnlyContext);
  const viewIds = trackingViewMetricIds ?? trackingMetricIds;
  const tabs: { key: OperationKind; label: string }[] =
    module === "stores"
      ? [
          { key: "storeUsage", label: "Daily usage" },
          { key: "storeItems", label: "Inventory" },
        ].filter(t => viewIds === null || viewIds.includes(t.key === "storeItems" ? "store-items" : "stores")) as { key: OperationKind; label: string }[]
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
  const activeTab = tabs.some(t => t.key === tab) ? tab : tabs[0].key;
  const tabReadOnly = module === "stores" && trackingMetricIds !== null &&
    !trackingMetricIds.includes(activeTab === "storeItems" ? "store-items" : "stores");
  const [returnToExpense, setReturnToExpense] = useState(false);
  const [openCategory, setOpenCategory] = useState(false);
  const [openExpense, setOpenExpense] = useState(false);
  const startFirstCategory = () => {
    setReturnToExpense(true);
    setOpenCategory(true);
    setTab("accountCategories");
  };
  const startExpense = () => {
    setOpenExpense(true);
    setTab("accounts");
  };
  const categorySaved = () => {
    if (!returnToExpense) return;
    setReturnToExpense(false);
    setOpenCategory(false);
    setOpenExpense(true);
    setTab("accounts");
  };
  const tabsRef = useTabMotion(activeTab);
  const tabsNode = tabs.length > 1 && (
    <div ref={tabsRef} className="module-tabs" role="tablist" aria-label={`${module} sections`}>
      <span className="tab-motion-indicator" aria-hidden="true" />
      {tabs.map((t) => <button key={t.key} role="tab" aria-selected={activeTab === t.key}
        className={activeTab === t.key ? "selected" : ""} onClick={() => setTab(t.key)}>{t.label}</button>)}
    </div>
  );
  return (
    <div className={expensesOnly ? "expenses-page" : undefined}>
      {!expensesOnly && tabsNode}
      <SiteReadOnlyContext.Provider value={siteReadOnly || tabReadOnly}><div className="tab-motion-body"><Suspense fallback={<p role="status">Loading records…</p>}>
        <OperationsPage
          key={`${projectId}:${activeTab}:${expensesOnly}`}
          expensesOnly={expensesOnly && activeTab === "accounts"}
          kind={activeTab}
          projectId={projectId}
          companyId={companyId}
          tabsNode={expensesOnly ? tabsNode : undefined}
          expensesModule={expensesOnly}
          openNew={activeTab === "accountCategories" ? openCategory : openExpense}
          onFirstCategory={startFirstCategory}
          onStartExpense={startExpense}
          onCategorySaved={categorySaved}
          onCloseNew={() => { setOpenCategory(false); setOpenExpense(false); setReturnToExpense(false); }}
        />
      </Suspense></div></SiteReadOnlyContext.Provider>
    </div>
  );
}
function OperationsPage({
  kind,
  projectId,
  companyId,
  expensesOnly = false,
  expensesModule = false,
  tabsNode,
  openNew = false,
  onFirstCategory,
  onStartExpense,
  onCategorySaved,
  onCloseNew,
}: {
  kind: OperationKind;
  expensesOnly?: boolean;
  expensesModule?: boolean;
  projectId: string;
  companyId: string;
  tabsNode?: React.ReactNode;
  openNew?: boolean;
  onFirstCategory?: () => void;
  onStartExpense?: () => void;
  onCategorySaved?: () => void;
  onCloseNew?: () => void;
}) {
  const { db, role, readOnly, deleteOperationalRecord } =
    useStore();
  const legacyOnly=useLegacyHistory();
  const [search, setSearch] = useState("");
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);
  const { from, to, period, outsideBoundary, minimumDate } = useReportingPeriod();
  const [filter, setFilter] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<OperationRecord | "new" | null>(openNew ? "new" : null),
    [view, setView] = useState<OperationRecord | null>(null),
    [deleting, setDeleting] = useState<OperationRecord | null>(null),
    [photo, setPhoto] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const master = ["storeItems", "workActivities", "accountCategories"].includes(
    kind,
  );
  const writable = !readOnly && canWrite(role, kind);
  const hasActiveCategory = db.accountCategories.some(
    (row) => row.projectId === projectId && row.status === "Active",
  );
  const activeFilterCount = Object.values(filter).filter(Boolean).length;
  const addExpense = () => {
    if (hasActiveCategory) {
      if (kind === "accounts") setEditing("new");
      else onStartExpense?.();
    } else {
      onFirstCategory?.();
      if (kind === "accountCategories") setEditing("new");
    }
  };
  const [title, description, singular] = expensesOnly
    ? [
        "Daily Expenses",
        "Record and review site expenses.",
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
  const scopedRows = all.filter((r) => !expensesOnly || ("type" in r && r.type === "Expense"));
  const periodRows = scopedRows.filter((r) => !("date" in r) || inRange(r.date, from, to));
  const rows = periodRows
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
  const columns: { title: string; className?: string; render: (row: OperationRecord) => React.ReactNode }[] = operationColumns(kind, db, setPhoto);
  const polishedRecords = kind === "storeUsage" || kind === "issues" || kind === "workLogs";
  if (expensesOnly) {
    const amount = columns.find((column) => column.title === "Amount");
    if (amount) amount.className = "numeric-column";
  }
  columns.push({
    title: "Actions",
    render: (r) => (
      expensesOnly || polishedRecords ? <CompactRecordActions
        name={expensesOnly ? `expense ${"entryNumber" in r ? r.entryNumber : "record"}` :
          kind === "issues" ? `issue ${value(r, "title")}` :
          kind === "workLogs" ? `work entry ${displayDate(value(r, "date"))}` :
          `store usage for ${relationName(db, "storeItemId", value(r, "storeItemId"))} on ${displayDate(value(r, "date"))}`}
        record={r}
        onView={() => setView(r)}
        onEdit={writable ? () => setEditing(r) : undefined}
        onDelete={writable ? () => setDeleting(r) : undefined}
      /> : <RowActions
        record={r}
        onView={() => setView(r)}
        onEdit={writable ? () => setEditing(r) : undefined}
        onDelete={writable ? () => setDeleting(r) : undefined}
      />
    ),
  });
  return (
    <>
      {expensesModule && kind === "accountCategories" && <div className="expenses-desktop-heading"><PageHeading
        title={title} description={description}
        action={writable && all.length > 0 && <Button onClick={() => setEditing("new")}><Plus size={16} />Add Category</Button>}
      /></div>}
      {(!expensesModule || kind === "accounts") && <PageHeading
        title={title} description={description}
        action={expensesModule ? writable && <Button className="expenses-add-action" disabled={legacyOnly && !master} onClick={addExpense}>
          <Plus size={16} /><span className="expenses-add-full">Add Expense</span><span className="expenses-add-short">Add</span>
        </Button> : writable && <Button disabled={legacyOnly && !master} onClick={() => setEditing("new")}><Plus size={16} />Add {singular}</Button>}
      />}
      {expensesModule && kind === "accountCategories" && <div className="expenses-mobile-heading"><PageHeading
        title="Daily Expenses" description="Record and review site expenses."
        action={writable && <Button className="expenses-add-action" onClick={addExpense}><Plus size={16} /><span>Add</span></Button>}
      /></div>}
      {tabsNode}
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
        kind === "workActivities" && (
          <div className="info-note">
            <p>Create an activity type to begin recording daily work.</p>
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
      {expensesOnly && !hasActiveCategory && <p className="expenses-category-hint">Create a category before adding your first expense.</p>}
      {expensesOnly && (
        <div className="stats-grid compact-record-stats">
          <Stat
            label={`Total expenses · ${period.preset}`}
            value={money(s.expenses)}
            detail={period.preset === "All time" ? "All recorded dates · matching filters" : "Selected period · matching filters"}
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
      {expensesModule && kind === "accountCategories" && <div className="expenses-categories-heading"><h2>Categories</h2>{all.length > 0 && writable && <Button onClick={() => setEditing("new")}><Plus size={15} />Add category</Button>}</div>}
      {!(expensesModule && kind === "accountCategories" && !all.length) && <div className={expensesOnly ? "compact-record-controls" : undefined}>
      <div className={`filters ${expensesOnly ? "expenses-filters compact-record-filters" : polishedRecords ? "polished-operation-filters" : ""}`}>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={`Search ${title.toLowerCase()}…`}
        />
        {expensesOnly && <button type="button" className="btn btn-secondary expenses-mobile-filter-trigger" aria-expanded={filterPanelOpen} aria-controls="expenses-filter-panel" onClick={() => setFilterPanelOpen(!filterPanelOpen)}>
          <SlidersHorizontal size={16} aria-hidden="true" />Filters{activeFilterCount > 0 && <span className="expenses-filter-count" aria-label={`${activeFilterCount} active filters`}>{activeFilterCount}</span>}
        </button>}
        <div id={expensesOnly ? "expenses-filter-panel" : undefined} className={expensesOnly ? `expenses-filter-panel${filterPanelOpen ? " is-open" : ""}` : "operation-filter-fields"} aria-label={expensesOnly ? "Expense filters" : undefined}>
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
              <option value="">{kind === "storeUsage" ? (key === "storeItemId" ? "All store items" : "All usage statuses") : kind === "issues" ? ({ type: "All issue types", severity: "All severities", status: "All statuses" } as Record<string, string>)[key] : kind === "workLogs" ? (key === "activityId" ? "All activity types" : "All statuses") : `All ${key === "categoryId" ? "categories" : key === "paymentMode" ? "payment modes" : f?.label.toLowerCase() ?? key}`}</option>
              {options.map((o) => (
                <option key={o} value={o}>
                  {key.endsWith("Id") ? relationName(db, key, o) : o}
                </option>
              ))}
            </SmartSelect>
          );
        })}
        {expensesOnly && activeFilterCount > 0 && <button type="button" className="btn btn-ghost expenses-clear-filters" onClick={() => setFilter({})}>Clear filters</button>}
        </div>
        {!master && !expensesOnly && <ReportingDateRange compact={polishedRecords} summary={polishedRecords} />}
      </div>
      {expensesOnly && <CompactRecordPeriod />}
      </div>}
      {from && to && from > to && (
        <p className="error-message">
          {outsideBoundary ? "This period is before this site's reporting start date." : "The start date must be before the end date."}
        </p>
      )}
      {expensesOnly && <div className="expenses-list-heading"><h2>Expenses</h2><span>{rows.length} {rows.length === 1 ? "record" : "records"}</span></div>}
      <Table
        key={`${search}-${from}-${to}-${JSON.stringify(filter)}`}
        rows={rows}
        recordList={kind === "accountCategories" ? undefined : {
          totalCount: viewableRecordCount(scopedRows, minimumDate),
          periodCount: periodRows.length,
          onClear: () => { setSearch(""); setFilter({}); },
          onChangePeriod: master ? undefined : openReportingPeriodSelector,
        }}
        columns={columns}
        className={expensesOnly ? "expenses-record-table" : kind === "workLogs" ? "daily-work-record-table" : kind === "issues" || kind === "storeUsage" ? "operation-mobile-record-list" : undefined}
        preserveDesktopTable={kind === "issues" || kind === "storeUsage"}
        mobileCard={expensesOnly ? (row) => {
          if (!("entryNumber" in row)) return null;
          return <div className="expense-mobile-card">
            <button type="button" className="expense-card-open" aria-label={`View ${row.type.toLowerCase()} ${row.entryNumber}: ${row.description}`} onClick={() => setView(row)}>
              <span className="expense-card-top"><strong>{row.description || row.type}</strong><strong className="expense-card-amount">{money(row.amount)}</strong></span>
              <span className="expense-card-meta">{displayDate(row.date)}<span aria-hidden="true"> · </span>{relationName(db, "categoryId", row.categoryId)}<span aria-hidden="true"> · </span>{row.paymentMode}</span>
              <span className="expense-card-bottom"><span>{row.party}</span>{row.photo && <span className="expense-card-attachment"><Paperclip size={14} aria-hidden="true" />1 attachment</span>}</span>
            </button>
            <CompactRecordActions hideView name={`${row.type.toLowerCase()} ${row.entryNumber}`} record={row} onView={() => setView(row)} onEdit={writable ? () => setEditing(row) : undefined} onDelete={writable ? () => setDeleting(row) : undefined} />
          </div>;
        } : kind === "issues" || kind === "storeUsage" ? (row) => {
          if (kind === "issues" && "title" in row) return <div className="operation-mobile-row">
            <div className="operation-mobile-row-main">
              <strong>{row.title}</strong>
              <span>{displayDate(row.date)} · {row.severity} · {row.status}</span>
            </div>
            <CompactRecordActions name={`issue ${row.title}`} record={row} onView={() => setView(row)}
              onEdit={writable ? () => setEditing(row) : undefined}
              onDelete={writable ? () => setDeleting(row) : undefined} />
          </div>;
          if (kind === "storeUsage" && "used" in row) return <div className="operation-mobile-row">
            <div className="operation-mobile-row-main">
              <strong>{relationName(db, "storeItemId", row.storeItemId)}</strong>
              <span>{displayDate(row.date)} · Used: {row.used} · Quantity: {storeUsageQuantity(db, String(row.quantity ?? ""), row.storeItemId)}</span>
            </div>
            <CompactRecordActions name={`store usage for ${relationName(db, "storeItemId", row.storeItemId)} on ${displayDate(row.date)}`}
              record={row} onView={() => setView(row)}
              onEdit={writable ? () => setEditing(row) : undefined}
              onDelete={writable ? () => setDeleting(row) : undefined} />
          </div>;
          return null;
        } : undefined}
        empty={expensesModule && kind === "accountCategories" && !all.length ? "No categories yet" : `No ${title.toLowerCase()} records found.`}
        emptyDescription={expensesModule && kind === "accountCategories" && !all.length ? "Create categories that suit your site." : undefined}
        action={
          expensesModule && kind === "accountCategories" && !all.length && writable ? <Button onClick={() => setEditing("new")}>Add category</Button> :
          expensesOnly && writable && !legacyOnly ? <Button onClick={addExpense}>Add Expense</Button> :
          writable && !expensesModule && <Button disabled={legacyOnly && !master} onClick={() => setEditing("new")}>Add {singular}</Button>
        }
      />
      {expensesOnly && <p className="compact-record-history"><Link href="/accounts/history">Account history, including earlier receipts →</Link></p>}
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
                <strong>{r.days} {r.days === 1 ? "day" : "days"}</strong>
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
          defaults={expensesOnly ? { type: "Expense" } : undefined}
          lockedFields={expensesOnly ? ["type"] : []}
          collection={kind}
          record={
            editing === "new" ? undefined : (editing as RecordFor<typeof kind>)
          }
          projectId={projectId}
          companyId={companyId}
          title={`${editing === "new" ? "Add" : "Edit"} ${singular}`}
          compactLayout={expensesOnly}
          onSaved={kind === "accountCategories" ? onCategorySaved : undefined}
          onClose={() => { setEditing(null); onCloseNew?.(); }}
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
                    {kind === "storeUsage" && f.key === "quantity"
                      ? storeUsageQuantity(db, v, value(displayedView, "storeItemId"))
                      : f.key.endsWith("Id")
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
