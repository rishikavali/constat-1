"use client";
import { SmartSelect } from "./smart-select";
import { recordDefinition } from "@/lib/versioned-tracking";

import { useState } from "react";
import { Plus } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { machineSchema, type Machine } from "@/lib/models";
import { machineTypesForSite } from "@/lib/machine-types";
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
import { CompactRecordActions } from "./compact-record-actions";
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
}: {
  machine: Machine;
  onClose: () => void;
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
          <dd>{machine.status}</dd>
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
      title={`${machine ? "Edit" : "Add"} Machine`}
      className="compact-entry-modal"
    >
      <form className="record-form compact-entry-form compact-entry-form--machines" onSubmit={submit} noValidate>
        <div className="form-fields compact-entry-fields">
          <Field label="Machine name" required error={errors.name?.message}>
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
          <Field label="Status" required error={errors.status?.message}>
            <SmartSelect {...register("status")}>
              {statuses.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </SmartSelect>
          </Field>
          <Field label="Meter unit" error={errors.meterUnit?.message}>
            <SmartSelect {...register("meterUnit")}>
              <option value="">Not set</option>
              <option value="Hours">Hours</option>
              <option value="Kilometres">Kilometres</option>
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
                : "Saving record…"
              : machine
                ? "Save changes"
                : "Save record"}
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
  const legacyOnly=useLegacyHistory();
  const domain = cloudDomains.machinery;
  const scoped =
    domain.organizationId === companyId && domain.projectId === projectId;
  const machines = scoped ? (domain.data.machines ?? []) : [];
  const loading = !scoped || domain.loading;
  const loadError = scoped ? domain.error : "";
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState({ projectId, type: "" });
  const type = typeFilter.projectId === projectId ? typeFilter.type : "";
  const [editing, setEditing] = useState<Machine | "new" | null>(null);
  const [viewing, setViewing] = useState<Machine | null>(null);
  const [deleting, setDeleting] = useState<Machine | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const writable = !readOnly && canWrite(role, "machines");
  const siteMachineTypes = machineTypesForSite(machines, projectId);
  const selectedType = siteMachineTypes.includes(type) ? type : "";

  const retryLoad = () => refreshCloudDomain("machinery");

  const rows = machines
    .filter(
      (machine) =>
        !search ||
        [machine.name, machine.type, machine.identification, machine.status]
          .join(" ")
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .filter((machine) => !selectedType || machine.type === selectedType);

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
        action={writable ?
          <Button
            onClick={() => setEditing("new")} disabled={legacyOnly || (!writable || loading || !!loadError)}
          >
            <Plus size={16} />
            Add Machine
          </Button> : undefined
        }
      />
      {!writable && (
        <p className="info-note">
          {readOnly
            ? "This site is read-only. Machinery history remains available; see the site-access notice for the reason."
            : "You can view machinery assigned to this site. Only a Super Admin can add, edit, or delete machinery."}
        </p>
      )}
      <div className="filters compact-record-filters">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search machines…"
        />
        <SmartSelect
          aria-label="Filter type"
          value={selectedType}
          onChange={(event) => setTypeFilter({ projectId, type: event.target.value })}
        >
          <option value="">All machine types</option>
          {siteMachineTypes.map((machineType) => (
            <option key={machineType}>{machineType}</option>
          ))}
        </SmartSelect>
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
          key={`${projectId}-${search}-${selectedType}`}
          className="machinery-records-table"
          showAdditionalFields={false}
          rows={rows}
          recordList={{ totalCount: machines.length, periodCount: machines.length,
            onClear: () => { setSearch(""); setTypeFilter({ projectId, type: "" }); } }}
          empty={search || selectedType ? "No matching machinery" : "No machinery yet"}
          emptyDescription={search || selectedType ? "Try a different search or filter." : "Add equipment used on this site."}
          illustration={!search && !selectedType && !machines.length ? "machinery" : undefined}
          action={
            writable && !legacyOnly ? <Button
              variant="secondary"
              onClick={() => setEditing("new")}
            >
              Add Machine
            </Button> : undefined
          }
          columns={[
            {
              title: "Machine",
              render: (machine) => <strong>{machine.name}</strong>,
            },
            {
              title: "Identification",
              render: (machine) => machine.identification || "—",
            },
            {
              title: "Meter unit",
              render: (machine) => machine.meterUnit || "—",
            },
            {
              title: "Status",
              render: (machine) => <Badge>{machine.status}</Badge>,
            },
            {
              title: "Actions",
              render: (machine) => (
                <CompactRecordActions
                  name={machine.name}
                  onView={() => setViewing(machine)}
                  onEdit={writable ? () => setEditing(machine) : undefined}
                  onDelete={writable ? () => setDeleting(machine) : undefined}
                />
              ),
            },
          ]}
          mobileCard={(machine) => <CompactRecordCard title={machine.name} date={<Badge>{machine.status}</Badge>}
            fields={[{ label: trackingFieldLabel(display, "Identification"), value: machine.identification || "—" }, { label: "Meter unit", value: machine.meterUnit || "—" }, { label: trackingFieldLabel(display, "Machine type"), value: machine.type }]}
            extra={<TrackingRecordValues record={machine} />}
            actions={<CompactRecordActions name={machine.name} onView={() => setViewing(machine)}
              onEdit={writable ? () => setEditing(machine) : undefined} onDelete={writable ? () => setDeleting(machine) : undefined} />} />}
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
        <MachineDetails machine={viewing} onClose={() => setViewing(null)} />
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
  return mode === "supabase" ? (
    <SupabaseMachineryPage projectId={projectId} companyId={companyId} />
  ) : (
    <RecordsPage kind="machines" projectId={projectId} companyId={companyId} />
  );
}
