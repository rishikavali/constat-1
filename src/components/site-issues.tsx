"use client";

import { useContext, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { issueSchema, type SiteIssue } from "@/lib/operations-models";
import { displayDate, inRange, today } from "@/lib/format";
import { canWrite } from "@/lib/permissions";
import { viewableRecordCount } from "@/lib/record-list-state";
import { useStore } from "./store";
import { Badge, Button, Confirm, Field, Modal, PageHeading, SearchInput, Table } from "./ui";
import { WorkspaceHeaderControls } from "./overview-header";
import { openReportingPeriodSelector, useReportingPeriod } from "./reporting-period";
import { SiteReadOnlyContext } from "./site-read-only";
import { CloudMediaImage } from "./cloud-media";
import { TrackingRecordValues, useLegacyHistory } from "./tracking-display";
import { relationName } from "./operation-config";

type IssueTab = "All" | "Open" | "Resolved";
const issueTab = (issue: SiteIssue) => issue.status === "Resolved" ? "Resolved" : "Open";

export function SiteIssuesPage({ projectId }: { projectId: string; companyId: string }) {
  const { db, role, readOnly, saveOperationalRecord, deleteOperationalRecord } = useStore();
  const siteReadOnly = useContext(SiteReadOnlyContext);
  const legacyOnly = useLegacyHistory();
  const writable = !readOnly && !siteReadOnly && !legacyOnly && canWrite(role, "issues");
  const { from, to, minimumDate } = useReportingPeriod();
  const requestedIssueId = useSearchParams().get("issue");
  const [dismissedIssueId, setDismissedIssueId] = useState<string | null>(null);
  const [tab, setTab] = useState<IssueTab>("All");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<SiteIssue | "new" | null>(null);
  const [viewId, setViewId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const all = db.issues.filter(issue => issue.projectId === projectId);
  const linked = requestedIssueId !== dismissedIssueId ? all.find(issue => issue.id === requestedIssueId) : undefined;
  const view = all.find(issue => issue.id === viewId) ?? linked;
  const inPeriod = all.filter(issue => inRange(issue.date, from, to));
  const searched = inPeriod.filter(issue => `${issue.title} ${issue.description} ${issue.reportedBy}`.toLowerCase().includes(search.trim().toLowerCase()));
  const counts = { All: searched.length, Open: searched.filter(issue => issueTab(issue) === "Open").length,
    Resolved: searched.filter(issue => issueTab(issue) === "Resolved").length };
  const rows = searched.filter(issue => tab === "All" || issueTab(issue) === tab)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const openView = (issue: SiteIssue) => setViewId(issue.id);
  const closeView = () => { setViewId(null); setDismissedIssueId(requestedIssueId); };
  const resolve = async (issue: SiteIssue) => {
    if (busy) return;
    setBusy(true);
    try {
      await saveOperationalRecord("issues", { ...issue, status: "Resolved", resolvedDate: today() });
      toast.success("Issue marked resolved.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not resolve issue."); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!deleteId || busy) return;
    setBusy(true);
    try {
      await deleteOperationalRecord("issues", deleteId);
      setDeleteId(null); closeView(); toast.success("Issue deleted.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not delete issue."); }
    finally { setBusy(false); }
  };
  const status = (issue: SiteIssue) => <Badge className="site-issue-status">{issue.status}</Badge>;
  return <div className="site-issues-page">
    <PageHeading title="Site issues" description="Report site problems and keep their resolution up to date."
      action={<WorkspaceHeaderControls action={writable && <Button onClick={() => setEditing("new")}><Plus size={16} />Report issue</Button>} />} />
    <div className="site-issues-controls">
      <SearchInput value={search} onChange={setSearch} placeholder="Search site issues…" />
      <div className="site-issues-tabs" role="tablist" aria-label="Issue status">
        {(["All", "Open", "Resolved"] as const).map(name =>
          <button key={name} type="button" role="tab" aria-selected={tab === name} className={tab === name ? "selected" : ""}
            onClick={() => setTab(name)}>{name} <span>{counts[name]}</span></button>)}
      </div>
    </div>
    <Table key={`${projectId}:${tab}:${search}:${from}:${to}`} rows={rows} className="site-issues-table" showAdditionalFields={false}
      preserveDesktopTable mobileCard={issue => <div className="site-issue-mobile-row">
        <div><strong>{issue.title}</strong><span>{displayDate(issue.date)} · {status(issue)}</span></div>
        <Button variant="secondary" onClick={() => openView(issue)} aria-label={`View ${issue.title}`}>View</Button>
      </div>}
      recordList={{ totalCount: viewableRecordCount(all, minimumDate), periodCount: inPeriod.length,
        onClear: () => { setSearch(""); setTab("All"); }, onChangePeriod: openReportingPeriodSelector }}
      columns={[
        { title: "Date", render: issue => displayDate(issue.date) },
        { title: "Issue", render: issue => <span className="site-issue-title">{issue.title}</span> },
        { title: "Status", render: status },
        { title: "View", render: issue => <Button variant="secondary" onClick={() => openView(issue)} aria-label={`View ${issue.title}`}>View</Button> },
      ]}
      empty={tab === "All" ? "No issues yet." : `No ${tab.toLowerCase()} issues in this period.`}
      action={writable && <Button onClick={() => setEditing("new")}>Report issue</Button>}
    />
    {editing && <IssueForm key={editing === "new" ? "new" : editing.id} record={editing === "new" ? undefined : editing}
      projectId={projectId} onClose={() => setEditing(null)} />}
    {view && <Modal open onClose={closeView} title={view.title} description="Saved site issue details." className="site-issue-details">
      <div className="site-issue-detail-status">{status(view)}</div>
      <dl className="details">
        <div><dt>Date</dt><dd>{displayDate(view.date)}</dd></div>
        {view.reportedBy && <div><dt>Reported by</dt><dd>{view.reportedBy}</dd></div>}
        {view.description && <div><dt>Details</dt><dd className="site-issue-long-text">{view.description}</dd></div>}
        {view.status === "Resolved" && <div><dt>Resolved</dt><dd>{view.resolvedAt ? new Date(view.resolvedAt).toLocaleString("en-IN") : view.resolvedDate ? displayDate(view.resolvedDate) : "Resolved"}</dd></div>}
        {([ ["Type", view.type], ["Severity", view.severity], ["Time", view.time], ["Location", view.location],
          ["Related machine", view.machineId ? relationName(db, "machineId", view.machineId) : ""],
          ["Related store item", view.storeItemId ? relationName(db, "storeItemId", view.storeItemId) : ""],
          ["Resolution notes", view.resolutionNotes] ] as const).filter(([, value]) => !!value).map(([label, value]) =>
          <div key={label}><dt>{label}</dt><dd className="site-issue-long-text">{value}</dd></div>)}
        {view.photo && <div><dt>Saved attachment</dt><dd><CloudMediaImage className="large-photo" path={view.photo} alt={`Attachment for ${view.title}`} /></dd></div>}
        <TrackingRecordValues record={view} details />
      </dl>
      {writable && <div className="form-actions">
        <Button variant="secondary" onClick={() => { closeView(); setEditing(view); }}>Edit</Button>
        {view.status !== "Resolved" && <Button disabled={busy} onClick={() => void resolve(view)}>{busy ? "Saving…" : "Mark resolved"}</Button>}
        <Button variant="ghost" disabled={busy} onClick={() => setDeleteId(view.id)}>Delete</Button>
      </div>}
    </Modal>}
    <Confirm open={!!deleteId} onClose={() => setDeleteId(null)} title="Delete issue?"
      description="This permanently removes the issue. Saved attachments and metadata will be removed with it."
      busy={busy} onConfirm={() => void remove()} />
  </div>;
}

function IssueForm({ record, projectId, onClose }: { record?: SiteIssue; projectId: string; onClose: () => void }) {
  const { saveOperationalRecord } = useStore();
  const [date, setDate] = useState(record?.date ?? today());
  const [title, setTitle] = useState(record?.title ?? "");
  const [description, setDescription] = useState(record?.description ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const stamp = new Date().toISOString();
    const draft: SiteIssue = { ...(record ?? { id: crypto.randomUUID(), projectId, createdAt: stamp, updatedAt: stamp,
      type: "", severity: "", status: "Open", time: "", machineId: "", storeItemId: "", location: "",
      reportedBy: "", photo: "", resolutionNotes: "", resolvedDate: "" }),
      date, title: title.trim(), description: description.trim() };
    const parsed = issueSchema.safeParse(draft);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Check the issue details."); return; }
    setError(""); setBusy(true);
    try { await saveOperationalRecord("issues", parsed.data); toast.success(record ? "Issue updated." : "Issue reported."); onClose(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Could not save issue."); }
    finally { setBusy(false); }
  };
  return <Modal open onClose={onClose} title={record ? "Edit issue" : "Report issue"} description="" className="site-issue-form-modal">
    <form className="record-form site-issue-form" onSubmit={save}>
      <Field label="Date" required><input type="date" required value={date} onChange={event => setDate(event.target.value)} /></Field>
      <Field label="Issue" required><input required maxLength={200} value={title} onChange={event => setTitle(event.target.value)} /></Field>
      <Field label="Details" ><textarea rows={3} maxLength={2000} value={description} onChange={event => setDescription(event.target.value)} /></Field>
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="form-actions"><Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : record ? "Save changes" : "Report issue"}</Button></div>
    </form>
  </Modal>;
}
