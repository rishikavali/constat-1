"use client";
import { SmartSelect } from "./smart-select";
import { useTabMotion } from "./interaction-motion";
import { recordDefinition } from "@/lib/versioned-tracking";

import { useRef, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { defaultMetricConfiguration, validateDefaultValues, type TrackingValues } from "@/lib/default-tracking";
import { DefaultTrackingFields } from "./default-tracking-fields";
import { useLegacyHistory, TrackingDefinitionProvider, RecordDefinitionBoundary, TrackingFieldLabel, TrackingRecordValues } from "./tracking-display";
import { toast } from "sonner";
import { newId } from "@/lib/id";
import {
  workActivitySchema,
  workLogSchema,
  workStatuses,
  type WorkActivity,
  type WorkLog,
} from "@/lib/operations-models";
import { displayDate, inRange, number, today } from "@/lib/format";
import {
  dailyWorkErrorMessage,
  workActivityFromRow,
  workActivityToInsert,
  workActivityToUpdate,
  workLogFromRow,
  workLogToInsert,
  workLogToUpdate,
} from "@/lib/supabase/daily-work";
import { OperationsModule } from "./operations";
import { useEntryWindow } from "./entry-edit-window";
import { businessDay } from "@/lib/entry-edit-window";
import { RowActions } from "./records";
import { CompactRecordActions } from "./compact-record-actions";
import { openReportingPeriodSelector, useReportingPeriod } from "./reporting-period";
import { WorkspaceHeaderControls } from "./overview-header";
import { viewableRecordCount } from "@/lib/record-list-state";
import { useStore } from "./store";
import {
  Badge,
  Button,
  Confirm,
  Field,
  Modal,
  ModalDismiss,
  PageHeading,
  SearchInput,
  Stat,
  Table,
} from "./ui";

type ActivityValues = Pick<WorkActivity, "name" | "defaultUnit" | "status">;

type LogValues = {
  date: string;
  activityId: string;
  location: string;
  quantity: string;
  unit: string;
  description: string;
  status: WorkLog["status"];
  notes: string;
};

function ActivityForm({
  activity,
  projectId,
  companyId,
  activities,
  onClose,
  onSaved,
}: {
  activity?: WorkActivity;
  projectId: string;
  companyId: string;
  activities: WorkActivity[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { supabase } = useStore();
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);
  const [id] = useState(() => activity?.id ?? newId());
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ActivityValues>({
    defaultValues: {
      name: activity?.name ?? "",
      defaultUnit: activity?.defaultUnit ?? "",
      status: activity?.status ?? "Active",
    },
  });

  const save = async (values: ActivityValues) => {
    setSaveError("");
    const duplicate = activities.some(
      (row) =>
        row.id !== activity?.id &&
        row.name.trim().toLowerCase() === values.name.trim().toLowerCase(),
    );
    if (duplicate) {
      setSaveError("An activity with this name already exists for this site.");
      return;
    }
    setSaving(true);
    try {
      const timestamp = new Date().toISOString();
      const parsed = workActivitySchema.parse({
        id,
        projectId,
        name: values.name,
        defaultUnit: values.defaultUnit,
        status: values.status,
        createdAt: activity?.createdAt ?? timestamp,
        updatedAt: timestamp,
      });
      const result = activity
        ? await supabase
            .from("work_activities")
            .update(workActivityToUpdate(parsed))
            .eq("id", activity.id)
            .eq("organization_id", companyId)
            .eq("project_id", projectId)
            .select("*")
            .single()
        : await supabase
            .from("work_activities")
            .insert(workActivityToInsert(parsed, companyId))
            .select("*")
            .single();
      if (result.error) throw result.error;
      workActivityFromRow(result.data);
      onSaved();
      toast.success(activity ? "Activity updated." : "Activity added.");
      onClose();
    } catch (error) {
      if (error && typeof error === "object" && "issues" in error)
        setSaveError("Check the highlighted fields and try again.");
      else
        setSaveError(
          dailyWorkErrorMessage(
            error instanceof Error
              ? error
              : (error as { code?: string; message?: string }),
          ),
        );
    } finally {
      setSaving(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      await handleSubmit(save)(event);
    } finally {
      submittingRef.current = false;
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`${activity ? "Edit" : "Add"} Work Activity`}
      description="Configure a work type for this construction site."
    >
      <form className="record-form" onSubmit={submit} noValidate>
        <div className="form-fields">
          <Field label="Activity name" required error={errors.name?.message}>
            <input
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
          <Field label="Default unit" error={errors.defaultUnit?.message}>
            <input
              placeholder="e.g. m³"
              {...register("defaultUnit", {
                maxLength: {
                  value: 2000,
                  message: "Use 2,000 characters or fewer.",
                },
              })}
            />
          </Field>
          <Field label="Status" required>
            <SmartSelect {...register("status")}>
              <option>Active</option>
              <option>Inactive</option>
            </SmartSelect>
          </Field>
          {saveError && (
            <div className="error-message" role="alert">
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
            {saving || isSubmitting ? "Saving…" : "Save activity"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function WorkLogForm({
  log,
  projectId,
  companyId,
  activities,
  logs,
  onClose,
  onSaved,
}: {
  log?: WorkLog;
  projectId: string;
  companyId: string;
  activities: WorkActivity[];
  logs: WorkLog[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { supabase,db } = useStore();
  const window = useEntryWindow(log);
  const config=recordDefinition(log??{},defaultMetricConfiguration(db,projectId,"work"));
  const [trackingValues,setTrackingValues]=useState<TrackingValues>(log?.trackingValues??{});
  const availableActivities = activities.filter(
    (row) => row.status === "Active" || row.id === log?.activityId,
  );
  const firstActivity =
    availableActivities.find((row) => row.id === log?.activityId) ??
    availableActivities[0];
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);
  const [id] = useState(() => log?.id ?? newId());
  const {
    register,
    handleSubmit,
    setValue,
    control,
    formState: { errors, isSubmitting },
  } = useForm<LogValues>({
    defaultValues: {
      date: log?.date ?? businessDay(),
      activityId: log?.activityId ?? firstActivity?.id ?? "",
      location: log?.location ?? "",
      quantity: log?.quantity === null || log?.quantity === undefined
        ? ""
        : String(log.quantity),
      unit: log?.unit ?? firstActivity?.defaultUnit ?? "",
      description: log?.description ?? "",
      status: log?.status ?? "Ongoing",
      notes: log?.notes ?? "",
    },
  });

  const workDate = useWatch({ control, name: "date" });
  const save = async (values: LogValues) => {
    setSaveError("");
    const numericQuantity = values.quantity.trim()
      ? Number(values.quantity)
      : null;
    const duplicate = logs.some(
      (row) =>
        row.id !== log?.id &&
        row.date === values.date &&
        row.activityId === values.activityId &&
        row.location.trim().toLowerCase() ===
          values.location.trim().toLowerCase() &&
        row.description.trim().toLowerCase() ===
          values.description.trim().toLowerCase() &&
        row.quantity === numericQuantity,
    );
    if (duplicate) {
      setSaveError("This work entry already appears in the selected site.");
      return;
    }
    setSaving(true);
    try {
      window.check(values.date);
      const timestamp = new Date().toISOString();
      validateDefaultValues(config,trackingValues,!log);
      const parsed = workLogSchema.parse({
        id,
        projectId,
        trackingValues,
        date: values.date,
        activityId: values.activityId,
        location: values.location,
        quantity: numericQuantity,
        unit: values.unit,
        description: values.description,
        status: values.status,
        notes: values.notes,
        createdAt: log?.createdAt ?? timestamp,
        updatedAt: timestamp,
      });
      const result = log
        ? await supabase
            .from("work_logs")
            .update(workLogToUpdate(parsed))
            .eq("id", log.id)
            .eq("organization_id", companyId)
            .eq("project_id", projectId)
            .select("*")
            .single()
        : await supabase
            .from("work_logs")
            .insert(workLogToInsert(parsed, companyId))
            .select("*")
            .single();
      if (result.error) throw result.error;
      workLogFromRow(result.data);
      onSaved();
      toast.success(log ? "Work entry updated." : "Work entry added.");
      onClose();
    } catch (error) {
      if (error && typeof error === "object" && "issues" in error)
        setSaveError("Check the highlighted fields and try again.");
      else
        setSaveError(
          dailyWorkErrorMessage(
            error instanceof Error
              ? error
              : (error as { code?: string; message?: string }),
          ),
        );
    } finally {
      setSaving(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      await handleSubmit(save)(event);
    } finally {
      submittingRef.current = false;
    }
  };

  const entryNotice = window.messageForDate(workDate);
  return (
    <TrackingDefinitionProvider config={config}><Modal
      open
      onClose={onClose}
      title={`${log ? "Edit" : "Add"} Work Entry`}
      description="Record work completed or underway on the selected site."
    >
      <form className="record-form" onSubmit={submit} noValidate>
        {entryNotice && <p className="hint" role="status">{entryNotice}</p>}
        <fieldset className="form-fields entry-window-fields" disabled={window.locked}>
          <Field label="Date" required error={errors.date?.message}>
            <input type="date" {...window.dateProps} {...register("date", { required: true })} />
          </Field>
          <Field label="Activity" required error={errors.activityId?.message}>
            <SmartSelect
              {...register("activityId", {
                required: "Choose an activity.",
                onChange: (event) => {
                  const selected = activities.find(
                    (row) => row.id === event.target.value,
                  );
                  if (selected?.defaultUnit)
                    setValue("unit", selected.defaultUnit);
                },
              })}
            >
              <option value="">Choose an activity</option>
              {availableActivities.map((activity) => (
                <option key={activity.id} value={activity.id}>
                  {activity.name}
                  {activity.status === "Inactive" ? " (Inactive)" : ""}
                </option>
              ))}
            </SmartSelect>
          </Field>
          <Field label="Location" error={errors.location?.message}>
            <input
              {...register("location", {
                maxLength: {
                  value: 2000,
                  message: "Use 2,000 characters or fewer.",
                },
              })}
            />
          </Field>
          <Field label="Quantity" error={errors.quantity?.message}>
            <input
              type="number"
              min="0"
              step="any"
              {...register("quantity", {
                validate: (value) =>
                  !value || Number(value) > 0 || "Enter a positive quantity.",
              })}
            />
          </Field>
          <Field label="Unit" error={errors.unit?.message}>
            <input
              {...register("unit", {
                maxLength: {
                  value: 2000,
                  message: "Use 2,000 characters or fewer.",
                },
              })}
            />
          </Field>
          <Field
            label="Description"
            required
            error={errors.description?.message}
          >
            <textarea
              {...register("description", {
                validate: (value) =>
                  value.trim() ? true : "This field is required.",
                maxLength: {
                  value: 2000,
                  message: "Use 2,000 characters or fewer.",
                },
              })}
            />
          </Field>
          <Field label="Status" required>
            <SmartSelect {...register("status")}>
              {workStatuses.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </SmartSelect>
          </Field>
          <Field label="Notes" error={errors.notes?.message}>
            <textarea
              {...register("notes", {
                maxLength: {
                  value: 2000,
                  message: "Use 2,000 characters or fewer.",
                },
              })}
            />
          </Field>
          <DefaultTrackingFields config={config} values={trackingValues} onChange={setTrackingValues} isNew={!log}/>
          {saveError && (
            <div className="error-message" role="alert">
              {saveError}
            </div>
          )}
        </fieldset>
        <div className="form-actions">
          <ModalDismiss><Button
            type="button"
            variant="secondary"
            disabled={saving || isSubmitting}
          >
            Cancel
          </Button></ModalDismiss>
          <Button type="submit" disabled={window.locked || window.isDateLocked(workDate) || saving || isSubmitting}>
            {saving || isSubmitting ? "Saving…" : "Save work entry"}
          </Button>
        </div>
      </form>
    </Modal></TrackingDefinitionProvider>
  );
}

function WorkLogDetails({
  log,
  activities,
  onClose,
}: {
  log: WorkLog;
  activities: WorkActivity[];
  onClose: () => void;
}) {
  const activity = activities.find((row) => row.id === log.activityId);
  return (
    <RecordDefinitionBoundary record={log}><Modal open onClose={onClose} title="Work entry details">
      <dl className="details">
        <div><dt><TrackingFieldLabel label="Date"/></dt><dd>{displayDate(log.date)}</dd></div>
        <div><dt><TrackingFieldLabel label="Activity"/></dt><dd>{activity?.name ?? "Unavailable"}</dd></div>
        <div><dt><TrackingFieldLabel label="Location"/></dt><dd>{log.location || "—"}</dd></div>
        <div>
          <dt><TrackingFieldLabel label="Quantity"/></dt>
          <dd>{log.quantity === null ? "—" : `${number(log.quantity)} ${log.unit}`}</dd>
        </div>
        <div><dt><TrackingFieldLabel label="Status"/></dt><dd><Badge>{log.status}</Badge></dd></div>
        <div><dt><TrackingFieldLabel label="Description"/></dt><dd>{log.description}</dd></div>
        <div><dt><TrackingFieldLabel label="Notes"/></dt><dd>{log.notes || "—"}</dd></div>
      <TrackingRecordValues record={log} details/>
      </dl>
    </Modal></RecordDefinitionBoundary>
  );
}

function SupabaseDailyWorkPage({
  projectId,
  companyId,
}: {
  projectId: string;
  companyId: string;
}) {
  const {
    supabase,
    role,
    cloudDailyWork,
    refreshDailyWork,
  } = useStore();
  const legacyOnly=useLegacyHistory();
  const [tab, setTab] = useState<"logs" | "activities">("logs");
  const tabsRef = useTabMotion(tab);
  const [search, setSearch] = useState("");
  const [editingActivity, setEditingActivity] = useState<
    WorkActivity | "new" | null
  >(null);
  const [editingLog, setEditingLog] = useState<WorkLog | "new" | null>(null);
  const [viewingLog, setViewingLog] = useState<WorkLog | null>(null);
  const [deletingActivity, setDeletingActivity] = useState<WorkActivity | null>(
    null,
  );
  const [deletingLog, setDeletingLog] = useState<WorkLog | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [initializing, setInitializing] = useState(false);
  const readOnly = useStore().readOnly;
  const { from, to, minimumDate } = useReportingPeriod();
  const isAdmin = !readOnly && role === "Super Admin";
  const { activities, logs, loading, error } = cloudDailyWork;
  const scoped =
    cloudDailyWork.organizationId === companyId &&
    cloudDailyWork.projectId === projectId;
  const visibleActivities = scoped ? activities : [];
  const visibleLogs = scoped ? logs : [];
  const filteredLogs = visibleLogs.filter((log) => {
    const activity = visibleActivities.find((row) => row.id === log.activityId);
    return (
      inRange(log.date, from, to) &&
      (!search ||
        [activity?.name, log.location, log.description, log.status, log.notes]
          .join(" ")
          .toLowerCase()
          .includes(search.toLowerCase()))
    );
  });
  const filteredActivities = visibleActivities.filter(
    (activity) =>
      !search ||
      [activity.name, activity.defaultUnit, activity.status]
        .join(" ")
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const todayLogs = visibleLogs.filter((row) => row.date === today());

  const initializeDefaults = async () => {
    setInitializing(true);
    const result = await supabase.rpc("initialize_default_work_activities", {
      target_project_id: projectId,
    });
    if (result.error) toast.error(dailyWorkErrorMessage(result.error));
    else {
      toast.success("Default work activities are ready.");
      refreshDailyWork();
    }
    setInitializing(false);
  };

  const deleteActivity = async () => {
    if (!deletingActivity || deleteBusy) return;
    setDeleteBusy(true);
    const result = await supabase
      .from("work_activities")
      .delete()
      .eq("id", deletingActivity.id)
      .eq("organization_id", companyId)
      .eq("project_id", projectId)
      .select("id")
      .single();
    if (result.error) toast.error(dailyWorkErrorMessage(result.error));
    else {
      setDeletingActivity(null);
      refreshDailyWork();
      toast.success("Unused activity deleted.");
    }
    setDeleteBusy(false);
  };

  const deleteLog = async () => {
    if (!deletingLog || deleteBusy) return;
    setDeleteBusy(true);
    const result = await supabase
      .from("work_logs")
      .delete()
      .eq("id", deletingLog.id)
      .eq("organization_id", companyId)
      .eq("project_id", projectId)
      .select("id")
      .single();
    if (result.error) toast.error(dailyWorkErrorMessage(result.error));
    else {
      setDeletingLog(null);
      refreshDailyWork();
      toast.success("Work entry deleted.");
    }
    setDeleteBusy(false);
  };

  return (
    <>
      <div ref={tabsRef} className="module-tabs" role="tablist" aria-label="Daily Work sections">
        <span className="tab-motion-indicator" aria-hidden="true" />
        <button
          role="tab"
          aria-selected={tab === "logs"}
          className={tab === "logs" ? "selected" : ""}
          onClick={() => setTab("logs")}
        >
          Work log
        </button>
        <button
          role="tab"
          aria-selected={tab === "activities"}
          className={tab === "activities" ? "selected" : ""}
          onClick={() => setTab("activities")}
        >
          Activity types
        </button>
      </div>
      <div className="tab-motion-body">
      <PageHeading
        title={tab === "logs" ? "Daily Work" : "Work Activity Types"}
        description={
          tab === "logs"
            ? "Record the construction work completed or underway on site."
            : "Configure the kinds of work recorded on this site."
        }
        action={tab === "logs" ? <WorkspaceHeaderControls action={
          tab === "logs" && !readOnly ? (
            <Button
              onClick={() => setEditingLog("new")} disabled={readOnly || legacyOnly || (loading || !!error || !visibleActivities.some((row) => row.status === "Active"))}
            >
              <Plus size={16} /> Add Work Entry
            </Button>
          ) : undefined
        } /> : isAdmin ? (
            <Button
              onClick={() => setEditingActivity("new")}
              disabled={loading || !!error}
            >
              <Plus size={16} /> Add Activity Type
            </Button>
          ) : undefined
        }
      />
      {tab === "activities" && !isAdmin && (
        <p className="info-note">
          Employee view: work activity configuration is read-only. Use the
          Work log tab to record site activity.
        </p>
      )}
      {!loading && !error && !visibleActivities.length && isAdmin && (
        <div className="info-note">
          <Button
            variant="secondary"
            onClick={() => void initializeDefaults()}
            disabled={initializing}
          >
            {initializing ? "Loading defaults…" : "Load default work activities"}
          </Button>
          <p>Adds Earthwork and Blasting only. You can also create custom activities.</p>
        </div>
      )}
      {tab === "logs" && !loading && !error && (
        <div className="stats-grid four">
          <Stat label="Entries today" value={todayLogs.length} detail="Selected site · today" />
          <Stat
            label="Completed today"
            value={todayLogs.filter((row) => row.status === "Completed").length}
            detail="Work marked completed"
          />
          <Stat
            label="Ongoing today"
            value={todayLogs.filter((row) => row.status === "Ongoing").length}
            detail="Work still underway"
          />
          <Stat
            label="Activity types"
            value={visibleActivities.filter((row) => row.status === "Active").length}
            detail="Active configuration"
          />
        </div>
      )}
      <div className="filters daily-work-record-filters">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={tab === "logs" ? "Search work entries…" : "Search activities…"}
        />
      </div>
      {loading || !scoped ? (
        <div className="panel loading" role="status" aria-live="polite">
          <p>Loading Daily Work…</p>
        </div>
      ) : error ? (
        <div className="panel empty" role="alert">
          <h3>Daily Work could not be loaded</h3>
          <p>{error}</p>
          <Button variant="secondary" onClick={refreshDailyWork}>Try again</Button>
        </div>
      ) : tab === "logs" ? (
        <Table
          key={`${projectId}-logs-${search}-${from}-${to}`}
          className="daily-work-record-table"
          rows={filteredLogs}
          recordList={{ totalCount: viewableRecordCount(visibleLogs, minimumDate),
            periodCount: visibleLogs.filter((log) => inRange(log.date, from, to)).length,
            onClear: () => setSearch(""), onChangePeriod: openReportingPeriodSelector }}
          empty={search ? "No matching work entries" : "No work entries yet"}
          emptyDescription={search ? "Try a different search." : "Record the first work entry for this site."}
          illustration={!search && !visibleLogs.length ? "work" : undefined}
          action={!readOnly && !legacyOnly && visibleActivities.some((row) => row.status === "Active")
            ? <Button variant="secondary" onClick={() => setEditingLog("new")}>Add Work Entry</Button>
            : undefined}
          columns={[
            { title: "Date", render: (log) => displayDate(log.date) },
            {
              title: "Activity",
              render: (log) =>
                visibleActivities.find((row) => row.id === log.activityId)?.name ??
                "Unavailable",
            },
            { title: "Location", render: (log) => log.location || "—" },
            {
              title: "Quantity",
              render: (log) =>
                log.quantity === null ? "—" : `${number(log.quantity)} ${log.unit}`,
            },
            { title: "Status", render: (log) => <Badge>{log.status}</Badge> },
            {
              title: "Description",
              render: (log) => <span className="truncate-note">{log.description}</span>,
            },
            {
              title: "Actions",
              render: (log) => (
                <CompactRecordActions
                  name={`work entry ${displayDate(log.date)}`}
                  record={log}
                  onView={() => setViewingLog(log)}
                  onEdit={readOnly ? undefined : () => setEditingLog(log)}
                  onDelete={readOnly ? undefined : () => setDeletingLog(log)}
                />
              ),
            },
          ]}
        />
      ) : (
        <Table
          key={`${projectId}-activities-${search}`}
          rows={filteredActivities}
          empty={search ? "No matching work activities" : "No work activity types yet"}
          emptyDescription={search ? "Try a different search." : "Set up an activity before recording work."}
          illustration={!search && !visibleActivities.length ? "work" : undefined}
          action={isAdmin ? <Button variant="secondary" onClick={() => setEditingActivity("new")}>Add Activity Type</Button> : undefined}
          columns={[
            { title: "Activity", render: (activity) => <strong>{activity.name}</strong> },
            { title: "Default unit", render: (activity) => activity.defaultUnit || "—" },
            { title: "Status", render: (activity) => <Badge>{activity.status}</Badge> },
            {
              title: "Actions",
              render: (activity) => (
                <RowActions
                  onEdit={isAdmin ? () => setEditingActivity(activity) : undefined}
                  onDelete={isAdmin ? () => setDeletingActivity(activity) : undefined}
                />
              ),
            },
          ]}
        />
      )}
      </div>
      {editingActivity && (
        <ActivityForm
          activity={editingActivity === "new" ? undefined : editingActivity}
          projectId={projectId}
          companyId={companyId}
          activities={visibleActivities}
          onClose={() => setEditingActivity(null)}
          onSaved={refreshDailyWork}
        />
      )}
      {editingLog && (
        <WorkLogForm
          log={editingLog === "new" ? undefined : editingLog}
          projectId={projectId}
          companyId={companyId}
          activities={visibleActivities}
          logs={visibleLogs}
          onClose={() => setEditingLog(null)}
          onSaved={refreshDailyWork}
        />
      )}
      {viewingLog && (
        <WorkLogDetails
          log={viewingLog}
          activities={visibleActivities}
          onClose={() => setViewingLog(null)}
        />
      )}
      <Confirm
        open={!!deletingActivity}
        onClose={() => !deleteBusy && setDeletingActivity(null)}
        onConfirm={() => void deleteActivity()}
        title="Delete activity type?"
        description="Unused activities can be deleted. If this activity has work history, keep the history and mark the activity inactive instead."
        busy={deleteBusy}
      />
      <Confirm
        open={!!deletingLog}
        onClose={() => !deleteBusy && setDeletingLog(null)}
        onConfirm={() => void deleteLog()}
        title="Delete work entry?"
        description="This Daily Work record will be permanently removed."
        busy={deleteBusy}
      />
    </>
  );
}

export function DailyWorkPage({
  projectId,
  companyId,
}: {
  projectId: string;
  companyId: string;
}) {
  const { mode } = useStore();
  return mode === "supabase" ? (
    <SupabaseDailyWorkPage projectId={projectId} companyId={companyId} />
  ) : (
    <OperationsModule module="work" projectId={projectId} companyId={companyId} />
  );
}
