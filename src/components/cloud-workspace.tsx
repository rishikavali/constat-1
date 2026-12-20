"use client";
import { SmartSelect } from "./smart-select";
import { TrackingAccessEditor } from "./tracking-access";
import { ProjectAccessEditor } from "./project-access";
import { CompleteSiteButton, useCompletedSiteHolds } from "./complete-site";
import { EditSiteButton } from "./edit-site";
import { useSiteStartDates } from "./site-start-date";
import { RenewSiteButton } from "./renew-site";

import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Copy, Plus, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { AuthGuard } from "./auth-guard";
import { PublicBrand } from "./public-brand";
import { SiteSubscription } from "./site-subscriptions";
import { RazorpayTestCheckout, useSiteCheckout } from "./razorpay-test-checkout";
import { billingCheckoutVisible } from "@/lib/billing-mode";
import { SITE_MONTHLY_PRICE, SITE_MONTHLY_PRICE_LABEL } from "@/lib/company-billing";
import { useStore } from "./store";
import { Badge, Button, Field, Modal, PageHeading, Table } from "./ui";
import { EmptyIllustration } from "./empty-illustration";
import { filterApprovedEmployees } from "@/lib/approved-employees";
import { readAllRows } from "@/lib/supabase/read-all";
import { TrackingActionMenu } from "./tracking-action-menu";
import { siteStartLabel, type SiteStartDate } from "@/lib/site-start-date";
import { MySitesDirectory } from "./my-sites-directory";
import { SiteSetupAction } from "./dashboard-site-setup";
import { employeeAccessLevel, summaryAccessHelp, workspaceHome } from "@/lib/workspace-access";

export function CompanyOnboarding() {
  const {
    acceptEmployeeInvitation,
    refreshWorkspace,
    workspace,
    logout,
    user,
  } = useStore();
  const [invitationCode, setInvitationCode] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const router = useRouter();
  const pendingMembership = workspace.organizationMemberships.some(
    (membership) =>
      membership.profile_id === workspace.authUser?.id &&
      membership.status === "pending",
  );
  const inactiveMembership = workspace.organizationMemberships.some(
    (membership) =>
      membership.profile_id === workspace.authUser?.id &&
      membership.status === "inactive",
  );
  return (
    <AuthGuard>
      <main className="status-page onboarding-page" id="main-content">
        <PublicBrand />
        <section className="status-card onboarding-card">
          <div className="onboarding-artwork"><EmptyIllustration kind={pendingMembership || inactiveMembership ? "employees" : "sites"} /></div>
          <span className="eyebrow">COMPANY SETUP</span>
          <h1>
            {inactiveMembership
              ? "Employee access deactivated."
              : pendingMembership
              ? "Waiting for approval."
              : "Join or create a company."}
          </h1>
          {inactiveMembership ? (
            <p>
              Your company access was deactivated by a Super Admin. Existing
              records are retained. Contact your company administrator if you
              believe this is a mistake.
            </p>
          ) : pendingMembership ? (
            <>
              <p>
                Your Employee request is pending. Ask your company Super Admin
                to approve it and assign a project.
              </p>
              <Button type="button" onClick={() => void refreshWorkspace()}>
                Check access again
              </Button>
            </>
          ) : (
            <>
              <p>
                Have an invitation code from a company Super Admin? Use it to
                request Employee access. Your confirmed email must match the
                invitation.
              </p>
              <form
                onSubmit={async (event) => {
                  event.preventDefault();
                  setError("");
                  setSaving(true);
                  try {
                    await acceptEmployeeInvitation(invitationCode);
                    setInvitationCode("");
                  } catch (caught) {
                    setError(
                      caught instanceof Error
                        ? caught.message
                        : "The invitation could not be accepted.",
                    );
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                <Field label="Invitation code" required>
                  <input
                    autoComplete="off"
                    maxLength={36}
                    value={invitationCode}
                    onChange={(event) => setInvitationCode(event.target.value)}
                  />
                </Field>
                <Button
                  type="submit"
                  disabled={saving || !invitationCode.trim()}
                >
                  {saving ? "Requesting…" : "Request Employee access"}
                </Button>
              </form>
              {error && (
                <p className="error-message" role="alert">
                  {error}
                </p>
              )}
              <p>
                To start a company, complete the {SITE_MONTHLY_PRICE} first-site checkout.
                Your company and site are created only after payment is verified.
              </p>
              <Link className="btn btn-secondary" href="/subscribe">
                Start a company
              </Link>
            </>
          )}
          <p className="muted">Signed in as {user?.email}</p>
          <Button
            variant="ghost"
            onClick={async () => {
              await logout();
              router.replace("/login");
            }}
          >
            Use another account
          </Button>
        </section>
        <p className="demo-disclaimer">
          <ShieldCheck size={16} /> Company ownership, project access and
          registered site records are enforced by Supabase. The demo remains
          browser-local.
        </p>
      </main>
    </AuthGuard>
  );
}
export function CloudMySites() {
  const {
    workspace,
    selection,
    createProject,
    role,
    canViewSummaries,
    selectWorkspace,
  } = useStore();
  const requestedSubscription = useSearchParams().get("subscription");
  const [open, setOpen] = useState(false);
  const startDates = useSiteStartDates(selection.companyId);
  const firstPayment = (id: string): SiteStartDate | undefined =>
    startDates.error ? { status: "missing" } : startDates.dates[id];
  const createRequest = useRef<string | null>(null);
  const [checkoutSite, setCheckoutSite] = useState<{ id: string; name: string; company: string } | null>(null);
  const creating = useRef(false);
  const [saving, setSaving] = useState(false);
  const checkout = useSiteCheckout({ organizationId: checkoutSite?.company ?? "", projectId: checkoutSite?.id ?? "", siteName: checkoutSite?.name ?? "", siteCount: 1, disabled: saving, onBusyChange: setSaving });
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    name: "",
    location: "",
    description: "",
  });
  const projects = workspace.projects.filter(
    (row) => row.organization_id === selection.companyId,
  );
  const subscriptionSiteId = role === "Super Admin"
    ? projects.find(project => project.id === requestedSubscription)?.id : undefined;
  const holds = useCompletedSiteHolds(projects);
  const openAddSite = () => { checkout.reset(); setCheckoutSite(null); setOpen(true); };
  const closeAddSite = () => {
    setOpen(false);
    if (checkoutSite) {
      selectWorkspace(checkoutSite.company, checkoutSite.id);
      setCheckoutSite(null);
    }
  };
  const set = (key: keyof typeof form, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));
  return (
    <>
      <MySitesDirectory
        key={subscriptionSiteId}
        dateLabel="First payment date"
        subscriptionSiteId={subscriptionSiteId}
        sites={projects.map(project => ({
          id: project.id,
          companyId: project.organization_id,
          name: project.name,
          location: project.location,
          status: project.status,
          startDate: siteStartLabel(firstPayment(project.id)),
        }))}
        currentSiteId={selection.projectId}
        isAdmin={role === "Super Admin"}
        onAddSite={openAddSite}
        addSiteDisabled={saving}
        onSelectSite={site => selectWorkspace(site.companyId, site.id)}
        renderManagement={(site, dateCell) => {
          const project = projects.find(row => row.id === site.id)!;
          return role === "Super Admin" ? <SiteSubscription
            key={`${project.organization_id}:${project.id}`}
            dateCell={dateCell}
            organizationId={project.organization_id}
            project={project}
            firstPayment={firstPayment(project.id)}
            retryDates={startDates.retry}
            onPaid={(projectId) => {
              if (projectId !== checkoutSite?.id) return;
              closeAddSite();
              toast.success("Payment verified. Your site is ready for tracking.");
            }}
            statusNote={holds[project.id] === "pausing" && <p role="alert">Read-only. Billing pause is not yet confirmed; retry completion.</p>}
            setupAction={project.status === "active" && <SiteSetupAction companyId={project.organization_id} projectId={project.id} />}
            actions={hasSetupAction => <><EditSiteButton project={project} />
              {!hasSetupAction && project.status === "active" && <SiteSetupAction menuItem companyId={project.organization_id} projectId={project.id} />}
              {project.status === "completed" ? holds[project.id] === "pausing" ? <CompleteSiteButton project={project} label="Retry completion" /> : <RenewSiteButton project={project} /> : <CompleteSiteButton project={project} />}</>}
          /> : <>
            <td className="site-status-cell"><Badge>{project.status === "completed" ? "Completed — read-only" : "Assigned"}</Badge></td>
            {dateCell}
            <td className="site-actions-cell">{project.status === "completed" ? <Link href={workspaceHome(canViewSummaries)} onClick={() => selectWorkspace(project.organization_id, project.id)}>View history</Link> : <span className="muted">—</span>}</td>
          </>;
        }}
        afterDirectory={(startDates.error || Object.values(startDates.dates).some(date => date.status === "missing")) && <p role="status" className="info-note">Some first-payment dates could not be verified. <Button variant="secondary" onClick={startDates.retry}>Retry dates</Button></p>}
      />
      <Modal
        open={open}
        onClose={closeAddSite}
        title="Add Site"
        description={`Early access price · ${SITE_MONTHLY_PRICE_LABEL}. This site has its own subscription and renewal date. It stays pending until its first payment is verified.`}
      >
        {checkoutSite && checkoutSite.company === selection.companyId ? <>
          <h3>Continue checkout for {checkoutSite.name}</h3>
          <p>This saved site remains locked until the server verifies its captured first payment and paid invoice. Closing this dialog keeps it pending; you can retry from this site’s payment options.</p>
          {billingCheckoutVisible ?
            <RazorpayTestCheckout controller={checkout} siteCount={1} disabled={saving} /> :
            <p role="status">Checkout is not enabled in this environment. Your site remains pending.</p>}
          <Button type="button" variant="secondary" disabled={saving} onClick={closeAddSite}>Return to sites</Button>
        </> : <form
          className="form-fields"
          onSubmit={async (event) => {
            event.preventDefault();
            if (creating.current) return;
            setError("");
            if (!form.name.trim() || !form.location.trim()) {
              setError("Project name and site location are required.");
              return;
            }
            creating.current = true;
            createRequest.current ??= crypto.randomUUID();
            setSaving(true);
            try {
              await createProject(form, createRequest.current);
              setCheckoutSite({ id: createRequest.current, name: form.name, company: selection.companyId });
              createRequest.current = null;
              toast.success("Pending site saved. Review and continue to its checkout.");
            } catch (caught) {
              setError(
                caught instanceof Error ? caught.message : "Unable to create project.",
              );
            } finally {
              creating.current = false;
              setSaving(false);
            }
          }}
        >
          <Field label="Project name" required>
            <input maxLength={200} value={form.name} onChange={(event) => set("name", event.target.value)} />
          </Field>
          <Field label="Site location" required>
            <input maxLength={200} value={form.location} onChange={(event) => set("location", event.target.value)} />
          </Field>
          <p className="hint">Reporting starts on the first day of verified paid access. The first payment date is when the invoice is paid (IST).</p>
          <Field label="Description">
            <textarea maxLength={2000} value={form.description} onChange={(event) => set("description", event.target.value)} />
          </Field>
          {error && <p className="error-message">{error}</p>}
          <div className="form-actions">
            <Button type="button" variant="secondary" onClick={closeAddSite}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save site and continue"}
            </Button>
          </div>
        </form>}
      </Modal>
    </>
  );
}

function EmployeeAccessLevelField({ value, onChange, disabled }: {
  value: boolean; onChange: (enabled: boolean) => void; disabled: boolean;
}) {
  const helpId = useId();
  return <div>
    <Field label="Access level">
      <SmartSelect aria-label="Access level" aria-describedby={helpId} value={value ? "co-admin" : "employee"}
        onChange={event => onChange(event.target.value === "co-admin")} disabled={disabled}>
        <option value="employee">Employee</option>
        <option value="co-admin">Co-admin</option>
      </SmartSelect>
    </Field>
    <p className="hint" id={helpId}>{summaryAccessHelp}</p>
  </div>;
}

export function CloudUserManagement() {
  const requestedSite = useSearchParams().get("reportSite");
  const {
    supabase,
    workspace,
    selection,
    createEmployeeInvitation,
    approveEmployeeMembership,
    setEmployeeSummaryAccess,
    deactivateEmployeeMembership,
    refreshWorkspace,
  } = useStore();
  const [saving, setSaving] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteSummaries, setInviteSummaries] = useState(false);
  const [inviteCode, setInviteCode] = useState({ companyId: "", value: "" });
  const [inviteError, setInviteError] = useState("");
  const [trackingAccess, setTrackingAccess] = useState<{companyId:string;profileId:string;employeeName:string}|null>(null);
  const [projectAccess, setProjectAccess] = useState<{companyId:string;profileId:string;employeeName:string}|null>(null);
  const [approving, setApproving] = useState("");
  const [approvalSummaries, setApprovalSummaries] = useState(false);
  const [accessEdit, setAccessEdit] = useState<{
    companyId: string; id: string; name: string; enabled: boolean;
  } | null>(null);
  const [accessError, setAccessError] = useState("");
  const [deactivating, setDeactivating] = useState("");
  const [selectedProjects, setSelectedProjects] = useState<string[]>([]);
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [siteFilter, setSiteFilter] = useState({ companyId: "", siteId: "all" });
  const [emailLookup, setEmailLookup] = useState<{
    companyId: string; userId: string; employeeIds: string;
    emails: Record<string, string>; error: string;
  }>({ companyId: "", userId: "", employeeIds: "", emails: {}, error: "" });
  const [emailRetry, setEmailRetry] = useState(0);
  const projects = workspace.projects.filter(
    (project) => project.organization_id === selection.companyId,
  );
  const activeProjects = projects.filter(
    (project) => project.status === "active",
  );
  const pendingEmployees = workspace.organizationMemberships.filter(
    (membership) =>
      membership.organization_id === selection.companyId &&
      membership.role === "employee" &&
      membership.status === "pending",
  );
  const employees = workspace.organizationMemberships.filter(
    (membership) =>
      membership.organization_id === selection.companyId &&
      membership.role === "employee" &&
      membership.status === "approved",
  );
  const companyId = selection.companyId;
  const userId = workspace.authUser?.id ?? "";
  const employeeIds = employees.map((membership) => membership.profile_id).sort().join(",");
  useEffect(() => {
    let active = true;
    if (!companyId || !userId || !employeeIds) return;
    void (async () => {
      try {
        const result = await readAllRows((from, to) => supabase
          .rpc("list_approved_employee_emails", { target_organization_id: companyId }, { count: "exact" })
          .select("*")
          .order("id")
          .range(from, to));
        if (active) setEmailLookup({
          companyId, userId, employeeIds,
          emails: Object.fromEntries(result.data.map(({ id, email }) => [id, email])),
          error: "",
        });
      } catch (caught) {
        if (active) setEmailLookup({
          companyId, userId, employeeIds, emails: {},
          error: caught instanceof Error ? caught.message : "Employee emails could not be loaded.",
        });
      }
    })();
    return () => { active = false; };
  }, [companyId, userId, employeeIds, emailRetry, supabase]);
  const emailLookupCurrent = emailLookup.companyId === companyId &&
    emailLookup.userId === userId && emailLookup.employeeIds === employeeIds;
  const emailsReady = !employeeIds || (emailLookupCurrent && !emailLookup.error);
  const linkedSiteId = requestedSite === selection.projectId ? requestedSite : undefined;
  const filterSiteId = siteFilter.companyId === companyId ? siteFilter.siteId : linkedSiteId;
  const selectedSiteId = projects.find(project => project.id === filterSiteId)?.id ?? "all";
  const matchingEmployees = filterApprovedEmployees(
    employees, workspace.projectMemberships, companyId, selectedSiteId,
    employeeSearch, emailLookupCurrent ? emailLookup.emails : {},
  );
  const selectedSiteName = projects.find((project) => project.id === selectedSiteId)?.name;
  const siteEmployees = selectedSiteId === "all" ? employees : filterApprovedEmployees(
    employees, workspace.projectMemberships, companyId, selectedSiteId, "", {},
  );
  return (
    <>
      <div className="user-management-page">
      <PageHeading
        title="User Management"
        description="Manage employees and their access."
        hideIcon
        action={<Button type="button" onClick={() => { setInviteSummaries(false); setInviteOpen(true); }}><Plus size={16} /> Invite employee</Button>}
      />
      <section className="user-pending-section" aria-labelledby="user-pending-heading">
        <div className="user-pending-bar">
          <h2 id="user-pending-heading">Pending requests <span className="user-pending-count">{pendingEmployees.length}</span></h2>
          {!pendingEmployees.length && <p>No pending requests</p>}
          <Button type="button" variant="secondary" disabled={saving === "refresh"} onClick={async () => {
            setSaving("refresh");
            try { await refreshWorkspace(); }
            catch (caught) { toast.error(caught instanceof Error ? caught.message : "Could not refresh requests."); }
            finally { setSaving(""); }
          }}><RefreshCw size={15} /> {saving === "refresh" ? "Refreshing…" : "Refresh"}</Button>
        </div>
        {!!pendingEmployees.length && <Table
          rows={pendingEmployees}
          empty="No Employee requests are waiting for approval."
          columns={[
            {
              title: "Employee",
              render: (membership) => (
                <strong>
                  {membership.profile?.full_name ??
                    membership.profile?.username ??
                    "Employee"}
                </strong>
              ),
            },
            {
              title: "Approval",
              render: (membership) => (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setApproving(membership.id);
                    setApprovalSummaries(membership.can_view_summaries);
                    setSelectedProjects([]);
                  }}
                >
                  Choose projects
                </Button>
              ),
            },
          ]}
        />}
        {pendingEmployees.some((membership) => membership.id === approving) && (
          <div className="access-form">
            <h3>Approve Employee access</h3>
            <p>
              Choose at least one active project. Approval and assignments save
              together.
            </p>
            <div className="site-checkboxes cloud-access-checkboxes">
              {activeProjects.map((project) => (
                <label key={project.id}>
                  <input
                    type="checkbox"
                    checked={selectedProjects.includes(project.id)}
                    disabled={saving === "approve"}
                    onChange={(event) =>
                      setSelectedProjects((current) =>
                        event.target.checked
                          ? [...current, project.id]
                          : current.filter((id) => id !== project.id),
                      )
                    }
                  />
                  {project.name}
                </label>
              ))}
            </div>
            <EmployeeAccessLevelField value={approvalSummaries} onChange={setApprovalSummaries} disabled={saving === "approve"} />
            <Button
              type="button"
              disabled={saving === "approve" || selectedProjects.length === 0}
              onClick={async () => {
                setSaving("approve");
                try {
                  await approveEmployeeMembership(approving, selectedProjects, approvalSummaries);
                  setApproving("");
                  setSelectedProjects([]);
                  toast.success(
                    "Employee approved and project access assigned.",
                  );
                } catch (caught) {
                  toast.error(
                    caught instanceof Error
                      ? caught.message
                      : "Unable to approve Employee.",
                  );
                } finally {
                  setSaving("");
                }
              }}
            >
              {saving === "approve" ? "Approving…" : "Approve and assign"}
            </Button>
          </div>
        )}
      </section>
      <section className="approved-employees-section" aria-labelledby="approved-employees-heading">
      <h2 id="approved-employees-heading">Approved employees</h2>
      <div className="approved-employee-filters">
        <label className="approved-employee-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search employees"
            placeholder="Search employees…"
            value={employeeSearch}
            onChange={(event) => setEmployeeSearch(event.target.value)}
          />
        </label>
        <label className="approved-employee-site-filter">
          <span>Site</span>
          <SmartSelect
            searchable={projects.length > 4}
            value={selectedSiteId}
            onChange={(event) => setSiteFilter({ companyId, siteId: event.target.value })}
          >
            <option value="all">All sites</option>
            {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </SmartSelect>
        </label>
        <span className="approved-employee-count" role="status">
          {emailsReady ? `${matchingEmployees.length} ${matchingEmployees.length === 1 ? "employee" : "employees"}` : "Loading employees…"}
        </span>
      </div>
      {emailLookupCurrent && emailLookup.error ? <div className="info-note" role="alert">
        Employee email search could not be loaded. {emailLookup.error}{" "}
        <Button type="button" variant="secondary" onClick={() => setEmailRetry((value) => value + 1)}>Retry</Button>
      </div> : !emailsReady ? <p className="info-note" role="status">Loading the complete approved Employee list…</p> : <Table
        className="approved-employees-table"
        key={`${companyId}:${selectedSiteId}:${employeeSearch.trim().toLocaleLowerCase()}`}
        rows={matchingEmployees}
        empty={!employees.length
          ? "No approved employees belong to this company yet."
          : !siteEmployees.length && selectedSiteName
            ? `No approved employees have access to ${selectedSiteName}.`
            : "No employees match your search and site filter."}
        columns={[
          {
            title: "Employee",
            render: (membership) => (
              <div>
                <strong>{membership.profile?.full_name ?? "Employee"}</strong>
                <small className="cell-sub">
                  {emailLookup.emails[membership.profile_id] ?? membership.profile?.username ?? membership.profile_id}
                </small>
              </div>
            ),
          },
          {
            title: "Access level",
            className: "approved-employee-access-column",
            render: (membership) => (
              <Button variant="secondary" aria-label={`Edit access level for ${membership.profile?.full_name ?? "employee"}`}
                disabled={Boolean(saving)} onClick={() => {
                  setAccessError("");
                  setAccessEdit({ companyId, id: membership.id, name: membership.profile?.full_name ?? "Employee",
                    enabled: membership.can_view_summaries });
                }}>
                {employeeAccessLevel(membership.can_view_summaries)}
              </Button>
            ),
          },
          {
            title: "Project access",
            className: "approved-employee-access-column",
            render: (membership) => (
              <Button variant="secondary" onClick={() => setProjectAccess({
                companyId: selection.companyId, profileId: membership.profile_id,
                employeeName: membership.profile?.full_name ?? "Employee",
              })}>Project access</Button>
            ),
          },
          {
            title: "Tracking access",
            className: "approved-employee-access-column",
            render: (membership) => <Button variant="secondary" onClick={() => setTrackingAccess({
              companyId: selection.companyId, profileId: membership.profile_id,
              employeeName: membership.profile?.full_name ?? "Employee",
            })}>Tracking access</Button>,
          },
          {
            title: "Actions",
            render: (membership) => (
              <TrackingActionMenu
                name={membership.profile?.full_name ?? "Employee"}
                actionLabel="Deactivate employee"
                destructive
                disabled={Boolean(saving)}
                onRemove={() => setDeactivating(membership.id)}
              />
            ),
          },
        ]}
      />}
      </section>
      </div>
      <Modal
        open={inviteOpen}
        onClose={() => { if (saving !== "invite") setInviteOpen(false); }}
        title="Invite employee"
        description="Enter the email they will verify at signup. Share the invitation code privately; it expires after seven days."
      >
        <form className="access-form user-invite-form" onSubmit={async (event) => {
          event.preventDefault();
          setInviteError("");
          setInviteCode({ companyId: "", value: "" });
          setSaving("invite");
          try {
            const targetCompanyId = selection.companyId;
            const code = await createEmployeeInvitation(inviteEmail, inviteSummaries);
            setInviteCode({ companyId: targetCompanyId, value: code });
            toast.success("Invitation ready to share.");
          } catch (caught) {
            setInviteError(caught instanceof Error ? caught.message : "Unable to invite Employee.");
          } finally {
            setSaving("");
          }
        }}>
          <Field label="Employee email" required>
            <input type="email" autoComplete="off" maxLength={320} value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} />
          </Field>
          <EmployeeAccessLevelField value={inviteSummaries} onChange={setInviteSummaries} disabled={saving === "invite"} />
          {inviteError && <p className="error-message" role="alert">{inviteError}</p>}
          {inviteCode.value && inviteCode.companyId === selection.companyId && <div className="user-invite-result" role="status">
            <Field label="Invitation code">
              <input readOnly value={inviteCode.value} onFocus={(event) => event.target.select()} />
            </Field>
            <Button type="button" variant="secondary" onClick={async () => {
              try { await navigator.clipboard.writeText(inviteCode.value); toast.success("Invitation code copied."); }
              catch { toast.error("Could not copy automatically. Select the code to copy it."); }
            }}><Copy size={15} /> Copy code</Button>
          </div>}
          <div className="form-actions">
            <Button type="button" variant="secondary" disabled={saving === "invite"} onClick={() => setInviteOpen(false)}>Close</Button>
            <Button type="submit" disabled={saving === "invite" || !inviteEmail.trim()}>{saving === "invite" ? "Preparing…" : "Create invitation"}</Button>
          </div>
        </form>
      </Modal>
      {accessEdit?.companyId === companyId && <Modal open title={`Access level · ${accessEdit.name}`}
        onClose={() => { if (saving !== "access") setAccessEdit(null); }}>
        <form className="access-form" onSubmit={async event => {
          event.preventDefault();
          if (saving) return;
          setSaving("access");
          setAccessError("");
          try {
            await setEmployeeSummaryAccess(accessEdit.id, accessEdit.enabled);
            setAccessEdit(null);
            toast.success("Access level saved.");
          } catch (caught) {
            setAccessError(caught instanceof Error ? caught.message : "Access level could not be saved.");
          } finally {
            setSaving("");
          }
        }}>
          <EmployeeAccessLevelField value={accessEdit.enabled} onChange={enabled => setAccessEdit({ ...accessEdit, enabled })} disabled={Boolean(saving)} />
          {accessError && <p className="error-message" role="alert">{accessError}</p>}
          <div className="form-actions">
            <Button type="button" variant="secondary" disabled={Boolean(saving)} onClick={() => setAccessEdit(null)}>Cancel</Button>
            <Button type="submit" disabled={Boolean(saving)}>{saving === "access" ? "Saving…" : "Save access level"}</Button>
          </div>
        </form>
      </Modal>}
      {projectAccess?.companyId === selection.companyId && <ProjectAccessEditor
        key={`${projectAccess.companyId}:${projectAccess.profileId}`}
        {...projectAccess}
        projects={projects.map(p => ({id:p.id,name:p.name,completed:p.status === "completed"}))}
        assignedIds={workspace.projectMemberships.filter(m => m.organization_id === projectAccess.companyId && m.profile_id === projectAccess.profileId && m.status === "active").map(m => m.project_id)}
        onClose={() => setProjectAccess(null)}
      />}
      {trackingAccess?.companyId === selection.companyId && <TrackingAccessEditor
        key={`${trackingAccess.companyId}:${trackingAccess.profileId}`}
        {...trackingAccess}
        initialSiteId={selectedSiteId === "all" ? linkedSiteId : selectedSiteId}
        projects={projects.filter(p => workspace.projectMemberships.some(m => m.project_id === p.id && m.profile_id === trackingAccess.profileId && m.status === "active")).map(p => ({id:p.id,name:p.name,completed:p.status === "completed"}))}
        onClose={() => setTrackingAccess(null)}
      />}
      <Modal
        open={Boolean(deactivating)}
        onClose={() => setDeactivating("")}
        title="Deactivate Employee?"
        description="This removes company access and revokes every project assignment. Existing site records and audit history remain."
      >
        <div className="form-actions">
          <Button
            type="button"
            variant="secondary"
            disabled={saving === "deactivate"}
            onClick={() => setDeactivating("")}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="danger"
            className="deactivate-employee-button"
            disabled={saving === "deactivate"}
            onClick={async () => {
              setSaving("deactivate");
              try {
                await deactivateEmployeeMembership(deactivating);
                setDeactivating("");
                toast.success("Employee access deactivated.");
              } catch (caught) {
                toast.error(
                  caught instanceof Error
                    ? caught.message
                    : "Unable to deactivate Employee.",
                );
              } finally {
                setSaving("");
              }
            }}
          >
            {saving === "deactivate" ? "Deactivating…" : "Deactivate Employee"}
          </Button>
        </div>
      </Modal>
      <p className="info-note">
        Employees can open only their assigned projects.
      </p>
    </>
  );
}
