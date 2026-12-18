"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { dailyRecordHref } from "@/lib/daily-report-navigation";
import { canWrite } from "@/lib/permissions";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { usesVersionedTracking } from "@/lib/versioned-tracking";
import { useEntryWindow } from "./entry-edit-window";
import { AttendanceMarkDialog, useAttendancePeople } from "./attendance";
import { MachineUsageRecordingDialog } from "./daily-machinery-usage";
import { WorkDiaryRecordingDialog } from "./work-records";
import { RecordForm } from "./record-form";
import { VersionedEntryForm } from "./versioned-tracking";
import { useStore, type DailyRecordingMetric } from "./store";
import { Button, Modal } from "./ui";

const recordingActions = {
  attendance: { label: "Mark attendance", collection: "attendance", domains: ["workforce"] },
  labour: { label: "Record labour count", collection: "labour", domains: ["workforce", "customTracking"] },
  "daily-machinery-usage": { label: "Record usage", collection: "defaultTrackingEntries", domains: ["customTracking"] },
  "daily-work-notes": { label: "Add diary note", collection: "workLogs", domains: ["customTracking"] },
} as const;

type RecordingProps = {
  metric: DailyRecordingMetric;
  projectId: string;
  date: string;
  onClose: () => void;
  onSaved: () => void;
};

export function DailyReportRecording({ standalone, ...props }: RecordingProps & { standalone: boolean }) {
  const { metric, projectId, date, onClose } = props;
  const { mode, selection, role, readOnly, trackingMetricIds, cloudDomains, prepareDailyRecording, refreshCloudDomain } = useStore();
  const action = recordingActions[metric];
  const permitted = !readOnly && canWrite(role, action.collection) &&
    (trackingMetricIds === null || trackingMetricIds.includes(metric)) &&
    (mode === "demo" || selection.projectId === projectId);
  const entryWindow = useEntryWindow(undefined, permitted);
  const [formOpened, setFormOpened] = useState(false);
  const canOpen = permitted && (formOpened || !entryWindow.isDateLocked(date));
  useEffect(() => {
    if (standalone && mode === "supabase" && canOpen) return prepareDailyRecording(projectId, metric);
  }, [standalone, mode, canOpen, prepareDailyRecording, projectId, metric]);

  const missing = mode === "supabase" ? action.domains.find(domain => {
    const state = cloudDomains[domain];
    return state.projectId !== projectId || state.organizationId !== selection.companyId ||
      state.recordingMetric !== (standalone ? metric : undefined) || state.loading || state.error;
  }) : undefined;
  if (canOpen && !missing && !formOpened) setFormOpened(true);
  if (!canOpen) return null;
  if (missing && !formOpened) {
    const error = cloudDomains[missing].recordingMetric === (standalone ? metric : undefined) && cloudDomains[missing].error;
    return <Modal open title={action.label} description={null} onClose={onClose}>
      {error ? <p role="alert">{error}</p> : <p role="status">Loading form…</p>}
      <div className="form-actions">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        {error && <Button onClick={() => refreshCloudDomain(missing)}>Retry</Button>}
      </div>
    </Modal>;
  }
  return <RecordingForm {...props} />;
}

function RecordingForm({ metric, projectId, date, onClose, onSaved }: RecordingProps) {
  const router = useRouter();
  if (metric === "attendance") {
    return <AttendanceRecording projectId={projectId} date={date} onClose={onClose} onSaved={onSaved} />;
  }
  if (metric === "labour") {
    return <LabourRecording projectId={projectId} date={date} onClose={onClose} onSaved={onSaved} />;
  }
  if (metric === "daily-machinery-usage") {
    return <MachineUsageRecordingDialog projectId={projectId} date={date} onClose={onClose} onSaved={onSaved}
      onOpenExisting={sheet => {
        onClose();
        router.push(dailyRecordHref("/daily-machinery-usage", projectId, sheet.date,
          { viewDate: sheet.date, ...(sheet.focusRecordId ? { entry: sheet.focusRecordId } : {}) }));
      }} />;
  }
  return <WorkDiaryRecordingDialog projectId={projectId} date={date} onClose={onClose} onSaved={onSaved}
    onOpenExisting={entry => {
      onClose();
      router.push(dailyRecordHref("/daily-work-notes", projectId, entry.date, { entry: entry.id }));
    }} />;
}

function LabourRecording({ projectId, date, onClose, onSaved }: Omit<RecordingProps, "metric">) {
  const { db, selection } = useStore();
  const [versioned] = useState(() => usesVersionedTracking(db, projectId, "labour"));
  return versioned
    ? <VersionedEntryForm id="labour" projectId={projectId} initialDate={date} onClose={onClose} onSaved={onSaved} />
    : <RecordForm collection="labour" projectId={projectId} companyId={selection.companyId}
      title={`Add ${defaultMetricConfiguration(db, projectId, "labour").name}`} defaults={{ date }}
      onClose={onClose} onSaved={onSaved} />;
}

function AttendanceRecording({ projectId, date, onClose, onSaved }: Omit<RecordingProps, "metric">) {
  const { db } = useStore();
  const { roster, people } = useAttendancePeople(projectId);
  return <AttendanceMarkDialog projectId={projectId} initialDate={date} people={people} roster={roster}
    attendanceRecords={db.attendance} onClose={onClose} onSaved={onSaved} />;
}
