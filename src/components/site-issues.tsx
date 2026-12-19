"use client";

import { DateInput } from "./date-input";
import { useContext, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { replaceRegisterQuery, useRegisterNavigation } from "./register-navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { issueIsOverdue, issueSchema, type SiteIssue } from "@/lib/operations-models";
import { displayDate, displayTimestamp, inRange, today } from "@/lib/format";
import { canWrite, type TestingRole } from "@/lib/permissions";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { workspaceTrackingItems } from "@/lib/tracking-workspace";
import { usesVersionedTracking, type VersionedTrackingEntry } from "@/lib/versioned-tracking";
import { viewableRecordCount } from "@/lib/record-list-state";
import { useStore } from "./store";
import { Badge, Button, Field, focusInvalidField, Modal, ModalDismiss, SearchInput, Table } from "./ui";
import { RecordViewActions } from "./record-view-actions";
import { RegisterHeader, RegisterToolbar } from "./overview-header";
import { openReportingPeriodSelector, useReportingPeriod } from "./reporting-period";
import { SiteWritesAllowedContext } from "./site-read-only";
import { CloudDomainGate } from "./cloud-domain";
import { RecordAttachment } from "./record-attachment";
import { TrackingDisplayProvider, TrackingRecordValues, useLegacyHistory } from "./tracking-display";
import { VersionedEntryForm } from "./versioned-tracking";
import { useEntryWindow } from "./entry-edit-window";
import { SmartSelect } from "./smart-select";
import { relationName } from "./operation-config";

type IssueTab = "All" | "Open" | "Resolved";
const issueTab = (issue: SiteIssue) => issue.status === "Resolved" ? "Resolved" : "Open";
const canWriteIssues = (role: TestingRole, metricIds: readonly string[] | null) =>
  canWrite(role, "issues") && (metricIds === null || metricIds.includes("issues"));

export function SiteIssuesPage({ projectId }: { projectId: string; companyId: string }) {
  const { db, role, readOnly, trackingMetricIds, deleteOperationalRecord } = useStore();
  const legacyOnly = useLegacyHistory();
  const writable = !readOnly && !legacyOnly && canWriteIssues(role, trackingMetricIds);
  const { from, to, minimumDate, period } = useReportingPeriod();
  const params = useSearchParams();
  const { search, setSearch, detailId, openDetail, closeDetail, scope } = useRegisterNavigation(projectId, "issue");
  const requestedStatus = params.get("status");
  const tab = requestedStatus === "Open" || requestedStatus === "Resolved" ? requestedStatus : "All";
  const setTab = (next: IssueTab) => replaceRegisterQuery(params => {
    if (next === "All") params.delete("status");
    else params.set("status", next);
  });
  const [editing, setEditing] = useState<SiteIssue | "new" | null>(null);
  const [resolving, setResolving] = useState<SiteIssue | null>(null);
  const all = db.issues.filter(issue => issue.projectId === projectId);
  const view = all.find(issue => issue.id === detailId && (!minimumDate || issue.date >= minimumDate));
  const viewWindow = useEntryWindow(view, !!view && writable);
  const todayOnSite = today();
  const inPeriod = all.filter(issue => inRange(issue.date, from, to));
  const searched = inPeriod.filter(issue => [issue.title, issue.description, issue.reportedBy, issue.assignedToName].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const counts = { All: searched.length, Open: searched.filter(issue => issueTab(issue) === "Open").length,
    Resolved: searched.filter(issue => issueTab(issue) === "Resolved").length };
  const rows = searched.filter(issue => tab === "All" || issueTab(issue) === tab)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const filters = `${tab}:${from}:${to}:${search}`;
  const emptyMessage = tab !== "Open" ? undefined : search.trim()
    ? { title: "No matching records", description: "Try a different search." }
    : { title: period.preset === "All time" ? "No open issues" : "No open issues for this period",
        description: "Issues appear here until they’re resolved." };
  const closeView = () => closeDetail();
  const status = (issue: SiteIssue) => <span className="site-issue-badges">
    <Badge className="site-issue-status">{issue.status}</Badge>
    {issueIsOverdue(issue, todayOnSite) && <Badge>Overdue</Badge>}
  </span>;
  return <div className="site-issues-page">
    <RegisterHeader title="Site issues" description="Report site problems and keep their resolution up to date." />
    <RegisterToolbar search={<SearchInput value={search} onChange={setSearch} placeholder="Search site issues…" />}
      action={writable && <Button onClick={() => setEditing("new")}><Plus size={16} />Report issue</Button>}
      searchAside={<div className="site-issues-tabs" role="tablist" aria-label="Issue status">
        {(["All", "Open", "Resolved"] as const).map(name =>
          <button key={name} type="button" role="tab" aria-selected={tab === name} className={tab === name ? "selected" : ""}
            onClick={() => setTab(name)}>{name} <span>{counts[name]}</span></button>)}
      </div>} />
    {detailId && !view && <p className="info-note" role="status">
      This issue is unavailable. <button className="text-link" type="button" onClick={closeView}>Dismiss</button>
    </p>}
    <Table key={filters} rows={rows} className="site-issues-table" showAdditionalFields={false}
      rowView={{ label: issue => `View ${issue.title}`, open: issue => openDetail(issue.id) }}
      recordList={{ totalCount: viewableRecordCount(all, minimumDate), periodCount: inPeriod.length, emptyMessage,
        history: { scope, filters }, onClear: () => { setSearch(""); setTab("All"); }, onChangePeriod: openReportingPeriodSelector }}
      columns={[
        { title: "Date", render: issue => displayDate(issue.date) },
        { title: "Issue", render: issue => <span className="site-issue-title">{issue.title}</span> },
        { title: "Assigned to", render: issue => issue.assignedToName?.trim() ||
          <span className="muted">{issue.assignedTo ? "Saved assignee" : "Unassigned"}</span> },
        { title: "Due date", render: issue => issue.targetResolutionDate ? displayDate(issue.targetResolutionDate) : <span className="muted">—</span> },
        { title: "Status", render: status },
      ]}
      action={writable && <Button onClick={() => setEditing("new")}>Report issue</Button>}
    />
    {editing && <IssueForm key={editing === "new" ? "new" : editing.id} record={editing === "new" ? undefined : editing}
      projectId={projectId} onClose={() => setEditing(null)} />}
    {view && <Modal open onClose={closeView} title={view.title} description={null} className="site-issue-details">
      <div className="site-issue-detail-status">{status(view)}</div>
      <dl className="details">
        <div><dt>Date</dt><dd>{displayDate(view.date)}</dd></div>
        {view.reportedBy && <div><dt>Reported by</dt><dd>{view.reportedBy}</dd></div>}
        {view.description && <div><dt>Details</dt><dd className="site-issue-long-text">{view.description}</dd></div>}
        {view.assignedToName && <div><dt>Assigned to</dt><dd>{view.assignedToName}</dd></div>}
        {view.targetResolutionDate && <div><dt>Target resolution date</dt><dd>{displayDate(view.targetResolutionDate)}</dd></div>}
        {view.resolvedByName && <div><dt>Resolved by</dt><dd>{view.resolvedByName}</dd></div>}
        {view.status === "Resolved" && <div><dt>Resolved</dt><dd>{view.resolvedAt ? displayTimestamp(view.resolvedAt) : view.resolvedDate ? displayDate(view.resolvedDate) : "Resolved"}</dd></div>}
        {([ ["Type", view.type], ["Time", view.time], ["Location", view.location],
          ["Related machine", view.machineId ? relationName(db, "machineId", view.machineId) : ""],
          ["Related store item", view.storeItemId ? relationName(db, "storeItemId", view.storeItemId) : ""],
          ["Resolution notes", view.resolutionNotes] ] as const).filter(([, value]) => !!value).map(([label, value]) =>
          <div key={label}><dt>{label}</dt><dd className="site-issue-long-text">{value}</dd></div>)}
        {view.photo && <div><dt>Saved attachment</dt><dd><RecordAttachment path={view.photo} title={`Attachment for ${view.title}`} /></dd></div>}
        <TrackingRecordValues record={view} details />
      </dl>
      <RecordViewActions record={view} onClose={closeView} deleteTitle={`Delete ${view.title}?`}
        onEdit={writable ? () => { closeView(); setEditing(view); } : undefined}
        onDelete={writable ? () => deleteOperationalRecord("issues", view.id) : undefined}>
        {writable && !viewWindow.locked && view.status !== "Resolved" &&
          <Button variant="secondary" onClick={() => setResolving(view)}>Mark resolved</Button>}
      </RecordViewActions>
    </Modal>}
    {resolving && writable && <ResolveIssueForm record={resolving} onClose={() => setResolving(null)} />}
  </div>;
}

type IssuePrefill = Pick<SiteIssue, "date" | "description">;

export function CreateIssueFromNote({ note }: { note: VersionedTrackingEntry }) {
  const { db, role, mode, selection, trackingMetricIds } = useStore();
  const siteWritable = useContext(SiteWritesAllowedContext);
  const { projectId } = note;
  if (!siteWritable || !canWriteIssues(role, trackingMetricIds) ||
    (mode === "supabase" && selection.projectId !== projectId) ||
    !workspaceTrackingItems(db, projectId).some(item => item.id === "issues")) return null;

  const configured = usesVersionedTracking(db, projectId, "issues");
  if (configured) {
    const { parameters } = defaultMetricConfiguration(db, projectId, "issues");
    if (!parameters.some(p => p.id === "description" && p.dataType === "text") ||
      !parameters.some(p => p.id === "date" && p.dataType === "date")) return null;
  }
  return <CloudDomainGate domains={configured ? ["customTracking"] : ["issues"]}>
    <TrackingDisplayProvider db={db} projectId={projectId} path="/issues">
      <DiaryIssueAction note={note} configured={configured} />
    </TrackingDisplayProvider>
  </CloudDomainGate>;
}

function DiaryIssueAction({ note, configured }: { note: VersionedTrackingEntry; configured: boolean }) {
  const entryWindow = useEntryWindow();
  const [prefill, setPrefill] = useState<IssuePrefill | null>(null);
  const close = () => setPrefill(null);
  const open = () => {
    const text = note.values.remarks?.trim() || note.values.works?.trim() || "";
    setPrefill(entryWindow.isDateLocked(note.date)
      ? { date: "", description: `Work Diary · ${displayDate(note.date)}\n${text}` }
      : { date: note.date, description: text });
  };
  return <>
    <Button type="button" variant="secondary" disabled={entryWindow.locked} onClick={open}>Create issue from this note</Button>
    {entryWindow.locked && <span className="hint" role="status">{entryWindow.message}</span>}
    {prefill && (configured
      ? <VersionedEntryForm id="issues" projectId={note.projectId} initialDate={prefill.date}
          initialIssueDescription={prefill.description} onClose={close} />
      : <IssueForm projectId={note.projectId} prefill={prefill} onClose={close} />)}
  </>;
}

function IssueForm({ record, projectId, prefill, onClose }: {
  record?: SiteIssue; projectId: string; prefill?: IssuePrefill; onClose: () => void;
}) {
  const { mode, user, saveOperationalRecord } = useStore();
  const entryWindow = useEntryWindow(record);
  const assignees = useIssueAssignees(projectId);
  const [id] = useState(() => record?.id ?? crypto.randomUUID());
  const [initial] = useState(() => ({
    assignedTo: record?.assignedTo ?? "",
    target: record?.targetResolutionDate ?? "",
    date: record?.date ?? prefill?.date ?? today(),
    title: record?.title ?? "",
    description: record?.description ?? prefill?.description ?? "",
  }));
  const [assignedTo, setAssignedTo] = useState(initial.assignedTo);
  const [target, setTarget] = useState(initial.target);
  const [date, setDate] = useState(initial.date);
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [titleError, setTitleError] = useState("");
  const changed = date !== initial.date || title !== initial.title || description !== initial.description ||
    assignedTo !== initial.assignedTo || target !== initial.target;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current || entryWindow.locked) return;
    setError("");
    setTitleError("");
    if (!title.trim()) {
      setTitleError("Enter an issue title.");
      focusInvalidField(event.currentTarget);
      return;
    }
    const stamp = new Date().toISOString();
    const draft: SiteIssue = { ...(record ?? { id, projectId, createdAt: stamp, updatedAt: stamp,
      type: "", severity: "", status: "Open", time: "", machineId: "", storeItemId: "", location: "",
      reportedBy: mode === "demo" ? user?.fullName ?? "" : "", photo: "", resolutionNotes: "", resolvedDate: "" }),
      date, title: title.trim(), description: description.trim(), assignedTo, targetResolutionDate: target,
      assignedToName: assignees.rows.find(option => option.id === assignedTo)?.name ??
        (assignedTo && assignedTo === record?.assignedTo ? record.assignedToName : "") };
    const parsed = issueSchema.safeParse(draft);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Check the issue details."); return; }
    submitting.current = true; setBusy(true);
    try { entryWindow.check(date); await saveOperationalRecord("issues", parsed.data); toast.success(record ? "Issue updated." : "Issue reported."); onClose(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Could not save issue."); }
    finally { submitting.current = false; setBusy(false); }
  };
  return <Modal open onClose={onClose} onBeforeClose={() => !submitting.current} hasUnsavedChanges={changed} title={record ? "Edit issue" : "Report issue"} description={null} className="site-issue-form-modal">
    <form className="record-form site-issue-form" onSubmit={save}>
      <Field label="Date" required><DateInput required value={date} {...entryWindow.dateProps} onChange={setDate} />
        {prefill?.date === "" && !date && <small className="hint">The diary date is outside the recording window. Choose an issue date.</small>}
      </Field>
      <Field label="Issue" required error={titleError}><input required maxLength={200} value={title} onChange={event => {
        setTitle(event.target.value);
        setTitleError("");
      }} /></Field>
      <Field label="Details" ><textarea rows={3} maxLength={2000} value={description} onChange={event => setDescription(event.target.value)} /></Field>
      <Field label="Assigned to">
        <SmartSelect value={assignedTo} disabled={assignees.loading || !!assignees.error || busy} onChange={event => setAssignedTo(event.target.value)}>
          <option value="">Unassigned</option>
          {assignedTo && !assignees.rows.some(option => option.id === assignedTo) &&
            <option value={assignedTo}>{record?.assignedToName || "Saved assignee"}</option>}
          {assignees.rows.map(option => <option value={option.id} key={option.id}>{option.label}</option>)}
        </SmartSelect>
      </Field>
      {assignees.loading && <p className="hint" role="status">Loading eligible users…</p>}
      {assignees.error && <p className="hint" role="alert">Could not load eligible users. <button className="text-link" type="button" onClick={assignees.retry}>Retry</button></p>}
      <Field label="Target resolution date"><DateInput label="Target resolution date" value={target} onChange={setTarget} /></Field>
      {entryWindow.locked && <p className="hint" role="status">{entryWindow.message}</p>}
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="form-actions"><ModalDismiss><Button type="button" variant="secondary" disabled={busy}>Cancel</Button></ModalDismiss>
        <Button type="submit" disabled={busy || entryWindow.locked}>{busy ? "Saving…" : record ? "Save changes" : "Report issue"}</Button></div>
    </form>
  </Modal>;
}

function assigneeOptions(people: { id: string; name: string; username?: string }[]) {
  const nameKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
  const groups = new Map<string, string[]>();
  for (const { id, name } of people) {
    const key = nameKey(name);
    const group = groups.get(key);
    if (group) group.push(id);
    else groups.set(key, [id]);
  }
  return people.map(({ id, name, username }) => {
    const matches = groups.get(nameKey(name))!;
    if (matches.length === 1) return { id, name, label: name };
    if (username) return { id, name, label: `${name} · @${username}` };

    // The picker already has the ID even when the viewer can't read this person's profile.
    let length = 8;
    while (length < id.length && matches.some(other => other !== id && other.startsWith(id.slice(0, length)))) length++;
    return { id, name, label: `${name} · ID ${id.slice(0, length)}` };
  });
}

function useIssueAssignees(projectId: string) {
  const { mode, users, memberships, supabase, selection, workspace } = useStore();
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; rows: { id: string; name: string }[]; error: string }>();
  const key = `${selection.companyId}:${projectId}:${attempt}`;
  useEffect(() => {
    if (mode !== "supabase") return;
    let active = true;
    void (async () => {
      try {
        const { data, error } = await supabase.rpc("site_issue_assignees", { target_project_id: projectId });
        if (active) setLoaded({ key, rows: data ?? [], error: error?.message ?? "" });
      } catch {
        if (active) setLoaded({ key, rows: [], error: "Could not load eligible users." });
      }
    })();
    return () => { active = false; };
  }, [key, mode, projectId, supabase]);

  if (mode === "demo") {
    const eligible = memberships.filter(member => member.projectId === projectId && member.status === "active" &&
      (member.trackingViewMetricIds ?? member.trackingMetricIds)?.includes("issues"));
    const rows = users.filter(user => user.status === "approved" && (user.role === "super_admin" ||
      eligible.some(member => member.userId === user.id))).map(user => ({ id: user.id, name: user.fullName, username: user.username }));
    return { rows: assigneeOptions(rows), loading: false, error: "", retry: () => {} };
  }
  const current = loaded?.key === key ? loaded : undefined;
  const usernames = new Map(workspace.organizationMemberships
    .filter(member => member.organization_id === selection.companyId && member.status === "approved")
    .map(member => [member.profile_id, member.profile?.username]));
  const rows = assigneeOptions((current?.rows ?? []).map(person => ({ ...person, username: usernames.get(person.id) })));
  return { rows, loading: !current, error: current?.error ?? "",
    retry: () => setAttempt(value => value + 1) };
}

function ResolveIssueForm({ record, onClose }: { record: SiteIssue; onClose: () => void }) {
  const { mode, user, saveOperationalRecord } = useStore();
  const window = useEntryWindow(record);
  const [note, setNote] = useState(record.resolutionNotes ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      window.check();
      const stamp = new Date().toISOString();
      await saveOperationalRecord("issues", issueSchema.parse({ ...record, status: "Resolved", resolvedDate: today(),
        resolutionNotes: note.trim(), updatedAt: stamp, ...(mode === "demo" ? {
          resolvedAt: stamp, resolvedBy: user?.id, resolvedByName: user?.fullName,
        } : {}) }));
      toast.success("Issue marked resolved.");
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not resolve issue.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  return <Modal open title="Resolve issue" description={record.title} onClose={onClose} onBeforeClose={() => !submitting.current}
    hasUnsavedChanges={note !== (record.resolutionNotes ?? "")}>
    <form className="record-form" onSubmit={save}>
      <Field label="Resolution note"><textarea rows={3} value={note} maxLength={2000} onChange={event => setNote(event.target.value)} /></Field>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions"><ModalDismiss><Button variant="secondary" type="button" disabled={busy}>Cancel</Button></ModalDismiss>
        <Button type="submit" disabled={busy || window.locked}>{busy ? "Saving…" : "Mark resolved"}</Button></div>
    </form>
  </Modal>;
}
