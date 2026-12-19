"use client";

import { Plus } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { siteMaterials, type SiteMaterial } from "@/lib/custom-material";
import { materialMetricIds } from "@/lib/default-tracking";
import { displayDate, inRange } from "@/lib/format";
import { materialLogRows, type MaterialLogRow } from "@/lib/material-log";
import { materials as legacyMaterials } from "@/lib/models";
import { canWrite } from "@/lib/permissions";
import { formatQuantity } from "@/lib/quantity-display";
import { viewableRecordCount } from "@/lib/record-list-state";
import { siteTrackingWorkspace, workspaceTrackingGroups } from "@/lib/tracking-workspace";
import { usesVersionedTracking } from "@/lib/versioned-tracking";
import { AddMaterialButton } from "./add-material";
import { CustomMaterialDetails, CustomMaterialEntryForm } from "./custom-material-records";
import { RegisterHeader, RegisterToolbar } from "./overview-header";
import { RecordForm } from "./record-form";
import { RecordViewActions } from "./record-view-actions";
import { RecordDetails } from "./records";
import { replaceRegisterQuery, useRegisterNavigation } from "./register-navigation";
import { openReportingPeriodSelector, ReportingPeriodGate, useReportingPeriod } from "./reporting-period";
import { SmartSelect } from "./smart-select";
import { useStore } from "./store";
import { TrackingDisplayProvider } from "./tracking-display";
import { Button, Empty, Field, Modal, SearchInput, Table } from "./ui";
import { VersionedEntryForm, VersionedMaterialDetails } from "./versioned-tracking";

type Site = { projectId: string; companyId: string };
type Editing = "choose" | { materialId: string; recordId?: string };

export function MaterialLogPage(props: Site) {
  const { projectId } = props;
  const { db, role, readOnly, trackingViewMetricIds, trackingMetricIds } = useStore();
  // Inactive registers can still be opened for their history, but cannot accept new entries.
  const visible = siteMaterials(db, projectId, trackingViewMetricIds ?? trackingMetricIds, { includeInactive: true });
  const setup = !visible.length && role === "Super Admin" && workspaceTrackingGroups(siteTrackingWorkspace(db, projectId))
    .some(group => group.id === "Materials" && !group.hidden);
  return <>
    <RegisterHeader title="Material Log" description="Record materials received and consumed on site."
      dateControl={visible.length ? undefined : null} />
    {visible.length > 0 ? <ReportingPeriodGate><MaterialLogRecords {...props} visible={visible} /></ReportingPeriodGate> :
      setup ? <Empty title="No materials configured" description="Materials added for this site will appear here."
        action={!readOnly && <AddMaterialButton projectId={projectId} />} /> :
        <Empty title="Material Log unavailable" description="You have no visible material registers on this site." />}
  </>;
}

function MaterialLogRecords({ projectId, companyId, visible }: Site & { visible: SiteMaterial[] }) {
  const { db, role, readOnly, trackingMetricIds } = useStore();
  const { search, setSearch, detailId, openDetail, closeDetail, scope } = useRegisterNavigation(projectId);
  const { from, to, minimumDate, outsideBoundary } = useReportingPeriod();
  const requested = useSearchParams().get("material") ?? "";
  const [editing, setEditing] = useState<Editing | null>(null);

  const writable = visible.filter(({ item, definition }) => !readOnly &&
    (!definition || definition.status === "Active") &&
    canWrite(role, definition ? "customTrackingEntries" : "transactions") &&
    (trackingMetricIds === null || trackingMetricIds.includes(item.id)));
  // Older links used the original material name. New filters use the register ID, even after a rename.
  const selected = visible.find(({ item }) => item.id === requested || item.id === materialMetricIds[requested])?.item.id ?? "";
  const filter = (id: string) => replaceRegisterQuery(params => {
    if (id) params.set("material", id);
    else params.delete("material");
  });
  const all = materialLogRows(db, projectId, visible);
  const period = all.filter(row => inRange(row.date, from, to));
  const term = search.trim().toLowerCase();
  const rows = period.filter(row => (!selected || row.material.item.id === selected) &&
    (!term || [row.material.item.label, row.date, displayDate(row.date), row.type, String(row.quantity), row.unit, ...row.search]
      .some(value => value?.toLowerCase().includes(term))));
  const filters = `${from}:${to}:${selected}:${search}`;
  const find = (id: string) => all.find(row => row.id === id && (!minimumDate || row.date >= minimumDate));
  const view = detailId ? find(detailId) : undefined;
  const choice = editing === "choose" ? null : editing;
  const target = choice && writable.find(material => material.item.id === choice.materialId);
  const editRow = choice && choice.recordId ? find(choice.recordId) : undefined;
  const add = writable.length > 0 && <Button onClick={() => setEditing("choose")}><Plus size={16} />Add Material Transaction</Button>;
  const options = (items: SiteMaterial[]) => items.map(({ item }) => <option key={item.id} value={item.id}>{item.label}</option>);

  return <>
    <RegisterToolbar search={<SearchInput value={search} onChange={setSearch} placeholder="Search material log…" />}
      searchAside={<SmartSelect aria-label="Filter material" value={selected} onChange={event => filter(event.target.value)}>
        <option value="">All materials</option>{options(visible)}
      </SmartSelect>} action={add} />
    {detailId && !view && <p className="info-note" role="status">
      This record is unavailable. <button className="text-link" type="button" onClick={closeDetail}>Dismiss</button>
    </p>}
    {from && to && from > to && <p className="error-message">
      {outsideBoundary ? "This period is before this site's reporting start date." : "The start date must be before the end date."}
    </p>}
    <Table key={filters} className="tracking-record-table material-record-table" rows={rows} action={add}
      illustration={!all.length ? "materials" : undefined}
      recordList={{ totalCount: viewableRecordCount(all, minimumDate), periodCount: period.length, history: { scope, filters },
        onClear: () => { setSearch(""); filter(""); }, onChangePeriod: openReportingPeriodSelector }}
      rowView={{ label: row => `View ${row.material.item.label} on ${displayDate(row.date)}`, open: row => openDetail(row.id) }}
      columns={[
        { title: "Date", render: row => displayDate(row.date) },
        { title: "Material", render: row => <strong>{row.material.item.label}</strong> },
        { title: "Type", render: row => row.type || "—" },
        { title: "Quantity", className: "numeric-column", render: row => <strong>{formatQuantity(row.quantity)}</strong> },
        { title: "Unit", className: "work-unit", render: row => row.unit || "—" },
      ]} />
    {editing === "choose" && writable.length > 0 && <Modal open title="Add Material Transaction"
      description="Choose a material to open its entry form." onClose={() => setEditing(null)} className="compact-entry-modal">
      <Field label="Material" required>
        <SmartSelect value="" onChange={event => setEditing({ materialId: event.target.value })}>
          <option disabled value="">Choose a material</option>{options(writable)}
        </SmartSelect>
      </Field>
      <div className="form-actions"><Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button></div>
    </Modal>}
    {choice && target && (!choice.recordId || editRow?.material.item.id === choice.materialId) &&
      <MaterialLogForm projectId={projectId} companyId={companyId} material={target} record={editRow?.record}
        onClose={() => setEditing(null)} />}
    {view && !editing && <MaterialLogDetails row={view} onClose={closeDetail}
      onEdit={writable.some(material => material.item.id === view.material.item.id) ? () => {
        setEditing({ materialId: view.material.item.id, recordId: view.id });
        closeDetail();
      } : undefined} />}
  </>;
}

function MaterialLogForm({ projectId, companyId, material, record, onClose }: Site & {
  material: SiteMaterial; record?: MaterialLogRow["record"]; onClose: () => void;
}) {
  const { db } = useStore();
  if (material.definition) return <CustomMaterialEntryForm definition={material.definition}
    entry={record && "definitionId" in record ? record : undefined} onClose={onClose} />;
  const id = material.legacyId;
  if (record && "metricId" in record || !record && usesVersionedTracking(db, projectId, id))
    return <VersionedEntryForm id={id} projectId={projectId} record={record} onClose={onClose} />;
  const type = legacyMaterials.find(name => materialMetricIds[name] === id);
  if (!type) return null;
  return <RecordForm collection="transactions" projectId={projectId} companyId={companyId}
    record={record && "material" in record ? record : undefined} defaults={{ material: type }} lockedFields={["material"]}
    title={`${record ? "Edit" : "Add"} ${material.item.label} Entry`} onClose={onClose} />;
}

function MaterialLogDetails({ row: { material, record }, onEdit, onClose }: {
  row: MaterialLogRow; onEdit?: () => void; onClose: () => void;
}) {
  const { db, deleteOperationalRecord } = useStore();
  const legacy = "material" in record;
  const actions = <RecordViewActions record={record} onClose={onClose} onEdit={onEdit}
    deleteTitle={`Delete material transaction on ${displayDate(record.date)}?`}
    onDelete={legacy && onEdit ? () => deleteOperationalRecord("transactions", record.id) : undefined} />;
  if (legacy) return <TrackingDisplayProvider db={db} projectId={record.projectId} path={material.item.href}>
    <RecordDetails row={record} db={db} onClose={onClose} actions={actions} />
  </TrackingDisplayProvider>;
  return <Modal open title={`${record.definition?.name ?? material.item.label} entry`} description="Saved material details."
    className="material-detail-modal" onClose={onClose}>
    {"metricId" in record ? <VersionedMaterialDetails entry={record} /> :
      material.definition && <CustomMaterialDetails entry={record} definition={material.definition} />}
    {actions}
  </Modal>;
}
