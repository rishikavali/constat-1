"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { employeeRegisterRows, visibleEmployeeRegisters, type EmployeeRegister, type EmployeeRegisterRow } from "@/lib/employee-register";
import { canWrite } from "@/lib/permissions";
import { flexibleTemplate } from "@/lib/versioned-tracking";
import { RegisterHeader, RegisterToolbar } from "./overview-header";
import { RecordForm } from "./record-form";
import { RecordDetails } from "./records";
import { RecordViewActions } from "./record-view-actions";
import { ExportMenu, reportCell, useRegisterReport } from "./report-export";
import { useStore } from "./store";
import { defaultTrackingValue, TrackingDefinitionProvider } from "./tracking-display";
import { Badge, Button, Empty, Modal, SearchInput, Table } from "./ui";
import { VersionedEntryForm } from "./versioned-tracking";

const columns = [
  { title: "Sl. No.", className: "work-serial", render: (_row: EmployeeRegisterRow, index: number) => index + 1 },
  { title: "Employee", render: ({ values }: EmployeeRegisterRow) => values.name || "—" },
  { title: "Designation", render: ({ values }: EmployeeRegisterRow) => values.designation || "—" },
  { title: "Employee code", className: "work-numeric", render: ({ values }: EmployeeRegisterRow) => values.code || "—" },
  { title: "Status", render: ({ values }: EmployeeRegisterRow) => values.status ? <Badge>{values.status}</Badge> : "—" },
];

export function EmployeesPage({ projectId, companyId, legacyNonTechnical = false }: {
  projectId: string;
  companyId: string;
  legacyNonTechnical?: boolean;
}) {
  const { db, trackingViewMetricIds, trackingMetricIds } = useStore();
  const params = useSearchParams();
  const [search, setSearch] = useState("");
  const category = params.get("category") ?? (legacyNonTechnical ? "non-technical" : null);
  const activeOnly = params.get("status") === "active";
  const query = search.trim().toLocaleLowerCase();
  const report = useRegisterReport();
  const registers = visibleEmployeeRegisters(db, projectId, trackingViewMetricIds ?? trackingMetricIds);
  const categoryFilter = registers.find(register => register.category === category);
  const sections = registers.map(register => {
    const allRows = employeeRegisterRows(db, projectId, register);
    const excluded = Boolean(categoryFilter && register !== categoryFilter);
    const rows = excluded ? [] : allRows.filter(({ kind, record, values }) => {
      if (activeOnly && values.status !== "Active") return false;
      if (!query) return true;
      const fields = kind === "versioned" ? record.values : { ...values, ...record.trackingValues };
      return Object.values(fields).some(value => typeof value === "string" && value.toLocaleLowerCase().includes(query));
    });
    return { register, allRows, rows, excluded };
  });
  function clearFilter() {
    const url = new URL(window.location.href);
    url.pathname = "/employees";
    url.searchParams.delete("category");
    url.searchParams.delete("status");
    window.history.replaceState(null, "", url);
  }
  return <div className="employee-register-page">
    <RegisterHeader title="Employees" description="Manage technical and non-technical employees at this site." dateControl={null} />
    {registers.length === 0 ? <Empty title="Tracking metric unavailable" description="Ask your company Super Admin for access to an employee category." /> : <>
      <RegisterToolbar search={<SearchInput value={search} onChange={setSearch} placeholder="Search employees…" />}
        secondaryActions={report && <ExportMenu makeReport={() => ({
          title: "Employees", site: report.site, period: "Current roster",
          sections: sections.filter(section => !section.excluded).map(section => ({
            title: section.register.heading,
            columns: columns.map(column => column.title),
            rows: section.rows.map((row, index) => columns.map(column => reportCell(column.render(row, index)))),
          })),
        })} />} />
      {(categoryFilter || activeOnly) && <div className="employee-register-filter">
        <span role="status">{[categoryFilter?.heading, activeOnly && "Active only"].filter(Boolean).join(" · ")}</span>
        <Button variant="ghost" onClick={clearFilter}>Clear filter</Button>
      </div>}
      {sections.map(({ register, allRows, rows, excluded }) => <EmployeeRegisterSection
        key={register.id} register={register} projectId={projectId} companyId={companyId}
        rows={rows} allRows={allRows}
        filterKey={`${category}:${activeOnly}:${search}`}
        empty={excluded ? "This category is outside the selected filter." : query ? "No employees match your search."
          : activeOnly ? "No active employees in this category." : "No employees in this category yet."} />)}
    </>}
  </div>;
}

function EmployeeRegisterSection({ register, projectId, companyId, rows, allRows, filterKey, empty }: {
  register: EmployeeRegister;
  projectId: string;
  companyId: string;
  rows: EmployeeRegisterRow[];
  allRows: EmployeeRegisterRow[];
  filterKey: string;
  empty: string;
}) {
  const { db, role, readOnly, trackingMetricIds, deleteOperationalRecord } = useStore();
  const [viewId, setViewId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const view = allRows.find(row => row.id === viewId);
  const writable = !readOnly && canWrite(role, "employees") &&
    (trackingMetricIds === null || trackingMetricIds.includes(register.id));
  const config = defaultMetricConfiguration(db, projectId, register.id);
  const useVersionedForm = allRows.some(row => row.kind === "versioned") || flexibleTemplate(config);
  const closeView = () => setViewId(null);
  const closeEdit = () => setEditing(false);
  const formTitle = view ? "Edit employee" : register.addLabel;
  const viewName = view?.values.name || "Employee record";
  const headingId = `employee-register-${register.category}`;
  return <section className="employee-register-section" aria-labelledby={headingId}>
    <div className="employee-register-heading">
      <h2 id={headingId}>{register.heading}</h2>
      {writable && <Button onClick={() => { closeView(); setEditing(true); }}><Plus size={16} />{register.addLabel}</Button>}
    </div>
    <Table key={filterKey} className="workforce-register-table employee-register-table work-value-table"
      register rows={rows} columns={columns} empty={empty} showAdditionalFields={false} report={false}
      rowView={{ label: row => `View ${row.values.name || "employee record"}`, open: row => setViewId(row.id) }} />
    {writable && editing && (view?.kind === "versioned" || (!view && useVersionedForm) ?
      <VersionedEntryForm id={register.id} projectId={projectId} record={view?.kind === "versioned" ? view.record : undefined}
        title={formTitle} employeeType={register.type} onClose={closeEdit} /> :
      <RecordForm collection="employees" projectId={projectId} companyId={companyId} record={view?.kind === "original" ? view.record : undefined}
        title={formTitle} defaults={{ employeeType: register.type }} lockedFields={["employeeType"]} onClose={closeEdit} />)}
    {view && !editing && (view.kind === "original" ? <TrackingDefinitionProvider config={config}>
      <RecordDetails row={view.record} db={db} onClose={closeView}
        actions={<RecordViewActions record={view.record} onClose={closeView} deleteTitle={`Delete ${viewName}?`}
          onEdit={writable ? () => setEditing(true) : undefined}
          onDelete={writable ? () => deleteOperationalRecord("employees", view.id) : undefined} />} />
    </TrackingDefinitionProvider> : <Modal open title={viewName} description={null} onClose={closeView}>
      <dl className="details">{view.record.definition.parameters.map(field => {
        const value = view.record.values[field.id];
        if (!value?.trim()) return null;
        return <div key={field.id}><dt>{field.name}</dt>
          <dd>{field.id === "status" ? <Badge>{value}</Badge> : defaultTrackingValue(value, field.dataType, field.unit)}</dd>
        </div>;
      })}</dl>
      <RecordViewActions record={view.record} onClose={closeView}
        onEdit={writable ? () => setEditing(true) : undefined} />
    </Modal>)}
  </section>;
}
