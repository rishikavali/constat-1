"use client";
import { useState } from "react";
import { useTabMotion } from "./interaction-motion";
import { TrackingAccessEditor } from "./tracking-access";
import { SiteAccessSummary } from "./site-access-summary";
import Link from "next/link";
import { toast } from "sonner";
import { useStore } from "./store";
import { Badge, Button, Field, Modal, ModalDismiss, PageHeading, Table, Confirm } from "./ui";
import { PublicUser } from "@/lib/auth-models";
import { displayDate } from "@/lib/format";
import { CloudMySites, CloudUserManagement } from "./cloud-workspace";
import { MySitesDirectory } from "./my-sites-directory";
import { SiteActionMenu } from "./site-action-menu";
import { SiteSetupAction } from "./dashboard-site-setup";
import { RecordForm } from "./record-form";
import type { Project } from "@/lib/models";
import { resolveDemoProjectSelection } from "@/lib/project-selection";
import { businessDay } from "@/lib/entry-edit-window";
import { workspaceHome } from "@/lib/workspace-access";
const date = (value: string) => displayDate(value.slice(0, 10));
const run = (action: () => void, message: string) => {
  try {
    action();
    toast.success(message);
    return true;
  } catch (e) {
    toast.error(e instanceof Error ? e.message : "Unable to save.");
    return false;
  }
};
export function MySites(props: { companyId: string; projectId: string; onSelectCompany: (id: string) => void }) {
  const { mode } = useStore();
  if (mode === "supabase") return <CloudMySites />;
  return <LocalMySites companyId={props.companyId} />;
}

function LocalMySites({ companyId }: { companyId: string }) {
  const { db, repo, user, requests, auth, selectWorkspace, role, memberships, selection, canViewSummaries } = useStore();
  const sites = repo.getSiteDirectory();
  const [request, setRequest] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState<Project | "new" | null>(null);
  const [siteAction, setSiteAction] = useState<{site: Project; action: "complete" | "reopen" | "delete"} | null>(null);
  const isAdmin = role === "Super Admin";
  const assigned = new Set(isAdmin ? db.projects.map(p => p.id) : memberships.filter(m => m.userId === user?.id && m.status === "active").map(m => m.projectId));
  const visibleSites = db.projects.filter(p => p.companyId === companyId && assigned.has(p.id));
  const currentSiteId = resolveDemoProjectSelection(db, selection);
  const siteName = (id: string) =>
    sites.find((s) => s.id === id)?.name ?? "Site no longer available";
  return (
    <>
      <MySitesDirectory
        dateLabel="Reporting start date"
        sites={visibleSites.map(p => ({id:p.id, companyId:p.companyId, name:p.name, location:p.location, status:p.status, startDate:p.startDate ? `Sample · ${displayDate(p.startDate)}` : "Sample date not set"}))}
        currentSiteId={currentSiteId}
        isAdmin={isAdmin}
        onAddSite={() => setEditing("new")}
        onSelectSite={site => selectWorkspace(site.companyId, site.id)}
        renderManagement={site => {
          const project = visibleSites.find(p => p.id === site.id)!;
          return <>
            <td className="site-status-cell"><Badge>{project.status === "Completed" ? "Completed — read-only" : "Active"}</Badge></td>
            <td className="site-actions-cell">{isAdmin ? <div className="site-row-actions">
              {project.status === "Active" && <SiteSetupAction companyId={project.companyId} projectId={project.id} />}
              <SiteActionMenu name={project.name}>
              <Button role="menuitem" type="button" variant="secondary" onClick={() => setEditing(project)}>Edit site</Button>
              {project.status === "Active" && <SiteSetupAction menuItem companyId={project.companyId} projectId={project.id} />}
              <Button role="menuitem" type="button" variant="secondary" onClick={() => setSiteAction({site:project,action:project.status === "Completed" ? "reopen" : "complete"})}>{project.status === "Completed" ? "Reopen site" : "Complete site"}</Button>
              <hr role="separator" />
              <Button role="menuitem" type="button" variant="secondary" onClick={() => setSiteAction({site:project,action:"delete"})}>Delete site</Button>
            </SiteActionMenu></div> : project.status === "Completed" ? <Link href={workspaceHome(canViewSummaries)} onClick={() => selectWorkspace(project.companyId, project.id)}>View history</Link> : <span className="muted">—</span>}</td>
          </>;
        }}
      />
      {editing && <RecordForm collection="projects" record={editing === "new" ? undefined : editing} companyId={companyId} projectId={currentSiteId} title={editing === "new" ? "Add Site" : "Edit site"} defaults={editing === "new" ? { startDate: businessDay() } : {}} onClose={() => setEditing(null)} />}
      <Confirm open={!!siteAction} onClose={() => setSiteAction(null)} title={`${siteAction?.action === "complete" ? "Complete" : siteAction?.action === "reopen" ? "Reopen" : "Delete"} ${siteAction?.site.name}?`} description={siteAction?.action === "delete" ? "This permanently deletes this demo site and its local records." : siteAction?.action === "complete" ? "This demo site will move to Completed. Its records remain available as read-only history." : "This demo site will return to Active."} onConfirm={() => {
        if (!siteAction) return;
        try {
          if (siteAction.action === "delete") repo.remove("projects",siteAction.site.id);
          else repo.save("projects",{...siteAction.site,status:siteAction.action === "complete" ? "Completed" : "Active",updatedAt:new Date().toISOString()});
          toast.success(siteAction.action === "complete" ? "Site completed." : siteAction.action === "reopen" ? "Site reopened." : "Site deleted.");
          setSiteAction(null);
        } catch (error) { toast.error(error instanceof Error ? error.message : "Unable to update site."); }
      }} />
      {!isAdmin && <>
      <h2 className="access-section-title">Available Sites</h2>
      <Table
        rows={sites.filter((s) => !assigned.has(s.id))}
        empty="No additional sites available."
        columns={[
          {
            title: "Site",
            render: (s) => <strong>{s.name}</strong>,
          },
          {
            title: "Access",
            render: (s) =>
              requests.some(
                (r) =>
                  r.userId === user?.id &&
                  r.projectId === s.id &&
                  r.status === "pending",
              ) ? (
                <Badge>Pending</Badge>
              ) : (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setRequest(s.id);
                    setMessage("");
                  }}
                >
                  Request Access
                </Button>
              ),
          },
        ]}
      />
      <h2 className="access-section-title">My Requests</h2>
      <Table
        rows={requests.filter((r) => r.userId === user?.id).toReversed()}
        empty="No site requests yet."
        columns={[
          { title: "Site", render: (r) => siteName(r.projectId) },
          { title: "Requested", render: (r) => date(r.requestedAt) },
          { title: "Status", render: (r) => <Badge>{r.status}</Badge> },
          { title: "Message", render: (r) => r.optionalMessage || "—" },
        ]}
      />
      </>}
      <Modal
        open={!!request}
        onClose={() => setRequest(null)}
        title={`Request access to ${siteName(request ?? "")}`}
        description="Your administrator will review this request."
      >
        <form
          className="access-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (
              run(
                () => auth.requestSite(request!, message),
                "Access requested.",
              )
            )
              setRequest(null);
          }}
        >
          <Field label="Message (optional)">
            <textarea
              maxLength={500}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </Field>
          <div className="form-actions">
            <ModalDismiss><Button
              type="button"
              variant="secondary"
            >
              Cancel
            </Button></ModalDismiss>
            <Button type="submit">Send Request</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
export function UserManagement() {
  const { mode } = useStore();
  if (mode === "supabase") return <CloudUserManagement />;
  return <LocalUserManagement />;
}

function LocalUserManagement() {
  const { users, memberships, requests, db, auth, selection } = useStore();
  const companyId = db.projects.find((project) => project.id === selection.projectId)?.companyId
    ?? db.companies.find((company) => company.id === selection.companyId)?.id
    ?? db.companies[0]?.id
    ?? "";
  const [trackingAccess, setTrackingAccess] = useState<{profileId:string;employeeName:string}|null>(null);
  const [tab, setTab] = useState("Pending Approvals");
  const tabsRef = useTabMotion(tab);
  const [editing, setEditing] = useState<{
    user: PublicUser;
    approve: boolean;
  } | null>(null);
  const [view, setView] = useState<PublicUser | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<{
    user: PublicUser;
    status: "rejected" | "inactive";
  } | null>(null);
  function edit(user: PublicUser, approve = false) {
    setEditing({ user, approve });
    setSelected(
      memberships
        .filter((m) => m.userId === user.id && m.status === "active")
        .map((m) => m.projectId),
    );
  }
  const employees = users.filter((u) => u.role === "employee");
  const accessible = (id: string) =>
    memberships.filter(
      (m) =>
        m.userId === id &&
        m.status === "active" &&
        db.projects.some((p) => p.id === m.projectId),
    );
  const assignments = view?.status === "approved" ? accessible(view.id).flatMap(assignment => {
    const project = db.projects.find(p => p.id === assignment.projectId && p.companyId === companyId);
    return project ? [{ project, assignment }] : [];
  }) : [];
  return (
    <>
      {trackingAccess && <TrackingAccessEditor key={`${companyId}:${trackingAccess.profileId}`} {...trackingAccess}
        companyId={companyId}
        projects={db.projects.filter(p => p.companyId === companyId && accessible(trackingAccess.profileId).some(m => m.projectId === p.id)).map(p => ({id:p.id,name:p.name,completed:p.status === "Completed"}))}
        onClose={()=>setTrackingAccess(null)}/>}
      <PageHeading
        title="User Management"
        description="Approve your team and decide which construction sites each employee can access."
      />
      <div
        ref={tabsRef}
        className="access-tabs"
        role="tablist"
        aria-label="User management sections"
      >
        <span className="tab-motion-indicator" aria-hidden="true" />
        {[
          "Pending Approvals",
          "Employees",
          "Site Access",
          "Site Access Requests",
        ].map((t) => (
          <button
            role="tab"
            aria-selected={tab === t}
            key={t}
            onClick={() => setTab(t)}
          >
            {t}
            {t === "Pending Approvals" &&
              ` (${employees.filter((u) => u.status === "pending").length})`}
          </button>
        ))}
      </div>
      <div className="tab-motion-body">
      {tab === "Site Access Requests" ? (
        <Table
          rows={requests.toReversed()}
          empty="No site access requests."
          columns={[
            {
              title: "Employee",
              render: (r) => (
                <div>
                  <strong>
                    {users.find((u) => u.id === r.userId)?.fullName ??
                      "Unknown employee"}
                  </strong>
                  <small className="cell-sub">{r.optionalMessage}</small>
                </div>
              ),
            },
            {
              title: "Project name",
              render: (r) =>
                db.projects.find((p) => p.id === r.projectId)?.name ??
                "Deleted site",
            },
            { title: "Requested", render: (r) => date(r.requestedAt) },
            { title: "Status", render: (r) => <Badge>{r.status}</Badge> },
            {
              title: "Actions",
              render: (r) =>
                r.status === "pending" ? (
                  <div className="inline-actions">
                    <Button
                      onClick={() =>
                        run(
                          () => auth.resolveRequest(r.id, true),
                          "Site access granted.",
                        )
                      }
                    >
                      Approve
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() =>
                        run(
                          () => auth.resolveRequest(r.id, false),
                          "Request rejected.",
                        )
                      }
                    >
                      Reject
                    </Button>
                  </div>
                ) : (
                  "Reviewed"
                ),
            },
          ]}
        />
      ) : (
        <Table
          rows={employees.filter((u) =>
            tab === "Pending Approvals"
              ? u.status === "pending"
              : tab === "Site Access"
                ? u.status === "approved"
                : u.status !== "pending",
          )}
          empty={
            tab === "Pending Approvals"
              ? "No accounts awaiting approval."
              : "No employees yet."
          }
          illustration={tab === "Pending Approvals" ? undefined : "employees"}
          columns={[
            {
              title: "Employee",
              render: (u) => (
                <div>
                  <strong>{u.fullName}</strong>
                  <small className="cell-sub">{u.username}</small>
                </div>
              ),
            },
            { title: "Email", render: (u) => u.email },
            {
              title:
                tab === "Pending Approvals" ? "Requested" : "Accessible Sites",
              render: (u) =>
                tab === "Pending Approvals"
                  ? date(u.createdAt)
                  : accessible(u.id)
                      .map(
                        (m) =>
                          db.projects.find((p) => p.id === m.projectId)?.name,
                      )
                      .join(", ") || "No sites assigned",
            },
            { title: "Status", render: (u) => <Badge>{u.status}</Badge> },
            { title: "Tracking access", render: u => u.status === "approved" ?
              <Button variant="secondary" onClick={() => setTrackingAccess({profileId:u.id,employeeName:u.fullName})}>Tracking access</Button> : "—" },
            {
              title: "Actions",
              render: (u) => (
                <div className="inline-actions">
                  <Button variant="ghost" onClick={() => setView(u)}>
                    View
                  </Button>
                  {u.status === "pending" ? (
                    <>
                      <Button onClick={() => edit(u, true)}>Approve</Button>
                      <Button
                        variant="secondary"
                        onClick={() =>
                          setConfirm({ user: u, status: "rejected" })
                        }
                      >
                        Reject
                      </Button>
                    </>
                  ) : u.status === "approved" ? (
                    <>
                      <Button variant="secondary" onClick={() => edit(u)}>
                        Project access
                      </Button>
                      {u.id !== "user-demo-employee" && (
                        <Button
                          variant="ghost"
                          onClick={() =>
                            setConfirm({ user: u, status: "inactive" })
                          }
                        >
                          Deactivate
                        </Button>
                      )}
                    </>
                  ) : (
                    <Button variant="secondary" onClick={() => edit(u, true)}>
                      Approve / Reactivate
                    </Button>
                  )}
                </div>
              ),
            },
          ]}
        />
      )}
      </div>
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={`${editing?.approve ? "Approve" : "Project access for"} ${editing?.user.fullName ?? ""}`}
        description="Select any number of construction sites. Leaving every box unchecked gives no site access."
      >
        <form
          className="access-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!editing) return;
            const { user, approve } = editing;
            if (
              run(
                () =>
                  approve
                    ? auth.setStatus(user.id, "approved", selected)
                    : auth.setSiteAccess(user.id, selected),
                approve ? "Employee approved." : "Site access updated.",
              )
            )
              setEditing(null);
          }}
        >
          <div className="site-checkboxes">
            {db.projects.length ? (
              db.projects.map((p) => (
                <label key={p.id}>
                  <input
                    type="checkbox"
                    checked={selected.includes(p.id)}
                    onChange={(e) =>
                      setSelected(
                        e.target.checked
                          ? [...selected, p.id]
                          : selected.filter((id) => id !== p.id),
                      )
                    }
                  />
                  <span>
                    <strong>{p.name}</strong>
                    <small>
                      {db.companies.find((c) => c.id === p.companyId)?.name} ·{" "}
                      {p.location}
                    </small>
                  </span>
                </label>
              ))
            ) : (
              <p>Create a project to assign site access.</p>
            )}
          </div>
          <div className="form-actions">
            <ModalDismiss><Button
              variant="secondary"
              type="button"
            >
              Cancel
            </Button></ModalDismiss>
            <Button type="submit">
              {editing?.approve ? "Approve Employee" : "Save Access"}
            </Button>
          </div>
        </form>
      </Modal>
      {view && <Modal
        open
        onClose={() => setView(null)}
        title={view.fullName}
        description="Employee account details"
      >
        <dl className="user-details">
          <dt>Username</dt>
          <dd>{view.username}</dd>
          <dt>Email</dt>
          <dd>{view.email}</dd>
          <dt>Status</dt>
          <dd><Badge>{view.status}</Badge></dd>
          <dt>Requested</dt>
          <dd>{date(view.createdAt)}</dd>
          <dt>Approved</dt>
          <dd>{view.approvedAt ? date(view.approvedAt) : "Not approved"}</dd>
          <dt>Approved by</dt>
          <dd>
            {users.find((u) => u.id === view.approvedBy)?.fullName ?? "—"}
          </dd>
          {view.status === "approved" && <>
            <dt>Assigned sites</dt>
            <dd className="assigned-sites">
              {assignments.length === 0 && "No sites assigned"}
              {assignments.map(({ project, assignment }) => (
                <div key={project.id}>
                  <strong>{project.name}</strong>
                  <SiteAccessSummary db={db} projectId={project.id}
                    siteAccess={project.status === "Completed" ? "readOnly" : "writable"}
                    grants={{
                      editIds: assignment.trackingMetricIds ?? [],
                      viewIds: assignment.trackingViewMetricIds ?? assignment.trackingMetricIds ?? [],
                    }}
                    workValues={false}
                  />
                </div>
              ))}
            </dd>
          </>}
        </dl>
      </Modal>}
      <Confirm
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={`${confirm?.status === "rejected" ? "Reject" : "Deactivate"} ${confirm?.user.fullName}?`}
        description="This account will not be able to enter the application. Existing operational records will be preserved."
        onConfirm={() => {
          if (
            confirm &&
            run(
              () => auth.setStatus(confirm.user.id, confirm.status),
              "Account status updated.",
            )
          )
            setConfirm(null);
        }}
      />
    </>
  );
}
