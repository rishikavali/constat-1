"use client";
import { SmartSelect } from "./smart-select";
import { recordDefinition } from "@/lib/versioned-tracking";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { machineSchema, type Machine } from "@/lib/models";
import { canWrite } from "@/lib/permissions";
import { newId } from "@/lib/id";
import { defaultMetricConfiguration, validateDefaultValues, type TrackingValues } from "@/lib/default-tracking";
import { DefaultTrackingFields } from "./default-tracking-fields";
import { useLegacyHistory, useTrackingDisplay, trackingFieldLabel, TrackingDefinitionProvider, RecordDefinitionBoundary, TrackingFieldLabel, TrackingRecordValues } from "./tracking-display";
import {
  machineFromRow,
  machineryErrorMessage,
  machineToInsert,
  machineToUpdate,
} from "@/lib/supabase/machinery";
import { useStore } from "./store";
import { RecordsPage } from "./records";
import { DashboardStandingDateRange, useReportingPeriod } from "./reporting-period";
import { machineAddedInRange } from "@/lib/machine-register";
import { CompactRecordCard } from "./compact-record-card";
import {
  Badge,
  Button,
  Confirm,
  Field,
  Modal,
  ModalDismiss,
  PageHeading,
  SearchInput,
  Table,
} from "./ui";

type MachineFormValues = Pick<
  Machine,
  "name" | "type" | "identification" | "meterUnit" | "status"
>;

const statuses = ["Active", "Maintenance", "Inactive"] as const;

function MachineDetails({
  machine,
  onClose,
  onEdit,
  onDelete,
}: {
  machine: Machine;
  onClose: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  return (
    <RecordDefinitionBoundary record={machine}><Modal
      open
      onClose={onClose}
      title="Record details"
      description="Saved details for this project."
    >
      <dl className="details">
        <TrackingRecordValues record={machine} details/>
        <div>
          <dt><TrackingFieldLabel label="Machine"/></dt>
          <dd>{machine.name}</dd>
        </div>
        <div>
          <dt><TrackingFieldLabel label="Type"/></dt>
          <dd>{machine.type}</dd>
        </div>
        <div>
          <dt><TrackingFieldLabel label="Identification"/></dt>
          <dd>{machine.identification || "—"}</dd>
        </div>
        {machine.meterUnit && <div>
          <dt>Meter unit</dt>
          <dd>{machine.meterUnit}</dd>
        </div>}
        <div>
          <dt><TrackingFieldLabel label="Status"/></dt>
          <dd><Badge>{machine.status}</Badge></dd>
        </div>
        <div>
          <dt><TrackingFieldLabel label="Created at"/></dt>
          <dd>{new Date(machine.createdAt).toLocaleString("en-IN")}</dd>
        </div>
        <div>
          <dt><TrackingFieldLabel label="Updated at"/></dt>
          <dd>{new Date(machine.updatedAt).toLocaleString("en-IN")}</dd>
        </div>
      </dl>
      {(onEdit || onDelete) && <div className="machine-detail-actions">
        {onEdit && <Button type="button" variant="secondary" onClick={onEdit}>Edit machine</Button>}
        {onDelete && <Button type="button" variant="danger" onClick={onDelete}>Delete machine</Button>}
      </div>}
    </Modal></RecordDefinitionBoundary>
  );
}

function MachineForm({
  machine,
  projectId,
  companyId,
  onClose,
  onSaved,
}: {
  machine?: Machine;
  projectId: string;
  companyId: string;
  onClose: () => void;
  onSaved: (machine: Machine) => void;
}) {
  const { supabase, db } = useStore();
  const config=recordDefinition(machine??{},defaultMetricConfiguration(db,projectId,"machinery"));
  const [trackingValues,setTrackingValues]=useState<TrackingValues>(machine?.trackingValues??{});
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const [id] = useState(() => machine?.id ?? newId());
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<MachineFormValues>({
    defaultValues: {
      name: machine?.name ?? "",
      type: machine?.type ?? "",
      identification: machine?.identification ?? "",
      meterUnit: machine?.meterUnit ?? "",
      status: machine?.status ?? "Active",
    },
  });

  const submit = handleSubmit(async (values) => {
    setSaveError("");
    setSaving(true);
    try {
      const timestamp = new Date().toISOString();
      validateDefaultValues(config,trackingValues,!machine);
      const parsed = machineSchema.parse({
        ...values,
        trackingValues,
        id,
        projectId,
        createdAt: machine?.createdAt ?? timestamp,
        updatedAt: timestamp,
      });
      const result = machine
        ? await supabase
            .from("machines")
            .update(machineToUpdate(parsed))
            .eq("id", machine.id)
            .eq("organization_id", companyId)
            .eq("project_id", projectId)
            .select("*")
            .single()
        : await supabase
            .from("machines")
            .insert(machineToInsert(parsed, companyId))
            .select("*")
            .single();
      if (result.error) throw result.error;
      onSaved(machineFromRow(result.data));
      toast.success(machine ? "Changes saved." : "Record added.");
      onClose();
    } catch (error) {
      if (error && typeof error === "object" && "issues" in error) {
        setSaveError("Check the highlighted fields and try again.");
      } else {
        setSaveError(
          machineryErrorMessage(
            error instanceof Error
              ? error
              : (error as { code?: string; message?: string }),
          ),
        );
      }
    } finally {
      setSaving(false);
    }
  });

  return (
    <TrackingDefinitionProvider config={config}><Modal
      open
      onClose={onClose}
      title={machine ? "Edit machine" : "Add machine"}
      description="* Required"
      className="compact-entry-modal machinery-entry-modal"
    >
      <form className="record-form compact-entry-form compact-entry-form--machines machinery-entry-form" onSubmit={submit} noValidate>
        <div className="form-fields compact-entry-fields">
          <Field className="entry-field-name" label="Machine name" required error={errors.name?.message}>
            <input
              aria-invalid={!!errors.name}
              placeholder="e.g. Excavator 01"
              {...register("name", {
                validate: (value) =>
                  value.trim() ? true : "This field is required.",
                maxLength: {
                  value: 200,
                  message: "Use 200 characters or fewer.",
                },
              })}
            />
          </Field>
          <Field label="Machine type" required error={errors.type?.message}>
            <input
              aria-invalid={!!errors.type}
              placeholder="Enter machine type"
              {...register("type", {
                validate: (value) => {
                  const trimmed = value.trim();
                  if (!trimmed) return "This field is required.";
                  return trimmed.length <= 200 || "Use 200 characters or fewer.";
                },
              })}
            />
          </Field>
          <Field
            label="Registration / identification"
            error={errors.identification?.message}
          >
            <input
              aria-invalid={!!errors.identification}
              {...register("identification", {
                maxLength: {
                  value: 2000,
                  message: "Use 2,000 characters or fewer.",
                },
              })}
            />
          </Field>
          <Field label="Meter unit" error={errors.meterUnit?.message}>
            <SmartSelect {...register("meterUnit")}>
              <option value="">Not set</option>
              <option value="Hours">Hours</option>
              <option value="Kilometres">Kilometres</option>
            </SmartSelect>
          </Field>
          <Field label="Status" required error={errors.status?.message}>
            <SmartSelect {...register("status")}>
              {statuses.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </SmartSelect>
          </Field>
          <DefaultTrackingFields config={config} values={trackingValues} onChange={setTrackingValues} isNew={!machine}/>
          {saveError && (
            <div role="alert" className="error-message">
              {saveError}
            </div>
          )}
        </div>
        <div className="form-actions">
          <ModalDismiss><Button
            type="button"
            variant="secondary"
            disabled={saving || isSubmitting}
          >
            Cancel
          </Button></ModalDismiss>
          <Button type="submit" disabled={saving || isSubmitting}>
            {saving || isSubmitting
              ? machine
                ? "Saving changes…"
                : "Saving machine…"
              : machine
                ? "Save changes"
                : "Save machine"}
          </Button>
        </div>
      </form>
    </Modal></TrackingDefinitionProvider>
  );
}

function SupabaseMachineryPage({
  projectId,
  companyId,
}: {
  projectId: string;
  companyId: string;
}) {
  const { supabase, role, readOnly, cloudDomains, refreshCloudDomain } = useStore();
  const display = useTrackingDisplay();
  const searchParams = useSearchParams();
  const { from, to, period, setPeriod } = useReportingPeriod();
  useEffect(() => {
    if (!searchParams.get("period") && period.preset === "Today") setPeriod({ preset: "All time" });
  }, [period.preset, searchParams, setPeriod]);
  const legacyOnly=useLegacyHistory();
  const domain = cloudDomains.machinery;
  const scoped =
    domain.organizationId === companyId && domain.projectId === projectId;
  const machines = scoped ? (domain.data.machines ?? []) : [];
  const loading = !scoped || domain.loading;
  const loadError = scoped ? domain.error : "";
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Machine | "new" | null>(null);
  const [viewing, setViewing] = useState<Machine | null>(null);
  const [deleting, setDeleting] = useState<Machine | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const writable = !readOnly && canWrite(role, "machines");

  const retryLoad = () => refreshCloudDomain("machinery");

  const periodRows = machines.filter((machine) => machineAddedInRange(machine.createdAt, from, to));
  const rows = periodRows
    .filter(
      (machine) =>
        !search ||
        [machine.name, machine.type, machine.identification, machine.status]
          .join(" ")
          .toLowerCase()
          .includes(search.toLowerCase()),
    );

  const saveMachine = () => refreshCloudDomain("machinery");

  const deleteMachine = async () => {
    if (!deleting || deleteBusy) return;
    setDeleteBusy(true);
    const result = await supabase
      .from("machines")
      .delete()
      .eq("id", deleting.id)
      .eq("organization_id", companyId)
      .eq("project_id", projectId)
      .select("id")
      .single();
    if (result.error) {
      toast.error(machineryErrorMessage(result.error));
    } else {
      refreshCloudDomain("machinery");
      setDeleting(null);
      toast.success("Record deleted.");
    }
    setDeleteBusy(false);
  };

  return (
    <>
      <PageHeading
        title="Machines"
        description="Manage the machines available at this site."
        action={<DashboardStandingDateRange label="Machines" />}
      />
      {!writable && (
        <p className="info-note">
          {readOnly
            ? "This site is read-only. Machinery history remains available; see the site-access notice for the reason."
            : "You can view machinery assigned to this site. Only a Super Admin can add, edit, or delete machinery."}
        </p>
      )}
      <div className="compact-record-controls">
        <div className="filters compact-record-filters machines-search">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search machines…"
          />
        </div>
        {writable && <Button className="machines-add-action"
          onClick={() => setEditing("new")} disabled={legacyOnly || loading || !!loadError}
        >
          <Plus size={16} />Add machine
        </Button>}
      </div>
      {loading ? (
        <div className="panel loading" role="status" aria-live="polite">
          <p>Loading machinery…</p>
        </div>
      ) : loadError ? (
        <div className="panel empty" role="alert">
          <h3>Machinery could not be loaded</h3>
          <p>{loadError}</p>
          <Button variant="secondary" onClick={retryLoad}>
            Try again
          </Button>
        </div>
      ) : (
        <Table
          key={`${projectId}-${search}-${from}-${to}`}
          className="machinery-records-table machinery-register-table work-value-table"
          showAdditionalFields={false}
          footerOutside
          recordNoun="machine"
          rows={rows}
          recordList={{ totalCount: machines.length, periodCount: periodRows.length,
            onClear: () => setSearch(""),
            onChangePeriod: () => document.querySelector<HTMLButtonElement>(".machines-page .dashboard-standing-filter-trigger")?.click() }}
          empty={search ? "No matching machines" : "No machines yet"}
          emptyDescription={search ? "Try a different search." : "Add equipment used on this site."}
          illustration={!search && !machines.length ? "machinery" : undefined}
          action={
            writable && !legacyOnly ? <Button
              variant="secondary"
              onClick={() => setEditing("new")}
            >
              Add machine
            </Button> : undefined
          }
          columns={[
            { title: "Sl. No.", className: "work-serial", render: (_row, index) => index + 1 },
            {
              title: "Machine",
              className: "machine-name-column",
              render: (machine) => machine.name,
            },
            {
              title: "Identification",
              render: (machine) => machine.identification || "—",
            },
            {
              title: "Meter unit",
              className: "work-unit",
              render: (machine) => machine.meterUnit || "—",
            },
            {
              title: "Status",
              render: (machine) => <Badge>{machine.status}</Badge>,
            },
            {
              title: "",
              className: "machine-view-column",
              render: (machine) => <Button type="button" variant="secondary" aria-label={`View ${machine.name}`} onClick={() => setViewing(machine)}>View</Button>,
            },
          ]}
          mobileCard={(machine) => <CompactRecordCard title={machine.name} date={<Badge>{machine.status}</Badge>}
            fields={[{ label: trackingFieldLabel(display, "Identification"), value: machine.identification || "—" }, { label: "Meter unit", value: machine.meterUnit || "—" }, { label: trackingFieldLabel(display, "Machine type"), value: machine.type }]}
            extra={<TrackingRecordValues record={machine} />}
            actions={<Button type="button" variant="secondary" aria-label={`View ${machine.name}`} onClick={() => setViewing(machine)}>View</Button>} />}
        />
      )}
      {editing && (
        <MachineForm
          machine={editing === "new" ? undefined : editing}
          projectId={projectId}
          companyId={companyId}
          onClose={() => setEditing(null)}
          onSaved={saveMachine}
        />
      )}
      {viewing && (
        <MachineDetails machine={viewing} onClose={() => setViewing(null)}
          onEdit={writable ? () => { setViewing(null); setEditing(viewing); } : undefined}
          onDelete={writable ? () => { setViewing(null); setDeleting(viewing); } : undefined} />
      )}
      <Confirm
        open={!!deleting}
        onClose={() => !deleteBusy && setDeleting(null)}
        title="Delete machine?"
        description="This record will be permanently removed. Machines with related site history cannot be deleted; mark them inactive instead."
        onConfirm={() => void deleteMachine()}
        busy={deleteBusy}
      />
    </>
  );
}

export function MachineryPage({
  projectId,
  companyId,
}: {
  projectId: string;
  companyId: string;
}) {
  const { mode } = useStore();
  return <div className="machines-page machinery-register">{mode === "supabase" ? (
    <SupabaseMachineryPage projectId={projectId} companyId={companyId} />
  ) : (
    <RecordsPage kind="machines" projectId={projectId} companyId={companyId} />
  )}</div>;
}
