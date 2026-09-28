"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Building2, FolderKanban, Plus, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { today, displayDate } from "@/lib/format";
import { monthlyCompanyTotalPaise, midCycleAdditionQuote } from "@/lib/company-billing";
import { AuthGuard } from "./auth-guard";
import { PublicBrand } from "./public-brand";
import { RazorpayTestCheckout } from "./razorpay-test-checkout";
import { useStore } from "./store";
import { Badge, Button, Field, Modal, PageHeading, Table } from "./ui";

export function CompanyOnboarding() {
  const {
    createOrganization,
    acceptEmployeeInvitation,
    refreshWorkspace,
    workspace,
    logout,
    user,
  } = useStore();
  const [name, setName] = useState("");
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
          <Building2 size={32} />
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
                Starting a new company instead? Its creator becomes Super Admin.
              </p>
              <form
                onSubmit={async (event) => {
                  event.preventDefault();
                  setError("");
                  if (!name.trim()) {
                    setError("Enter your company name.");
                    return;
                  }
                  setSaving(true);
                  try {
                    await createOrganization(name);
                    router.replace("/projects");
                  } catch (caught) {
                    setError(
                      caught instanceof Error
                        ? caught.message
                        : "The company could not be created.",
                    );
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                <Field label="Company name" required>
                  <input
                    autoComplete="organization"
                    maxLength={200}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                </Field>
                <Button type="submit" disabled={saving}>
                  {saving ? "Creating company…" : "Create company"}
                </Button>
              </form>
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
export function CloudProjectsPage() {
  const {
    workspace,
    selection,
    selectWorkspace,
    createProject,
    role,
  } = useStore();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    name: "",
    siteName: "",
    location: "",
    description: "",
    startDate: today(),
  });
  const organization = workspace.organizations.find(
    (row) => row.id === selection.companyId,
  );
  const projects = workspace.projects.filter(
    (row) => row.organization_id === selection.companyId,
  );
  const set = (key: keyof typeof form, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));
  return (
    <>
      <PageHeading
        title="Projects"
        description={`Create and open construction sites for ${organization?.name ?? "your company"}.`}
        action={
          <Button onClick={() => setOpen(true)} disabled={role !== "Super Admin"}>
            <Plus size={16} /> Add project
          </Button>
        }
      />
      <div className="section-heading">
        <h2>
          <FolderKanban size={18} /> Construction sites
        </h2>
        <span className="muted">{projects.length} total</span>
      </div>
      <Table
        rows={projects}
        empty="No projects yet. Create the first construction site."
        action={<Button onClick={() => setOpen(true)}>Add project</Button>}
        columns={[
          {
            title: "Project / site",
            render: (project) => (
              <div>
                <strong>{project.name}</strong>
                <small className="cell-sub">{project.site_name}</small>
              </div>
            ),
          },
          { title: "Location", render: (project) => project.location },
          {
            title: "Start date",
            render: (project) => displayDate(project.start_date),
          },
          { title: "Status", render: (project) => <Badge>{project.status}</Badge> },
          {
            title: "Selection",
            render: (project) =>
              project.id === selection.projectId ? (
                <Badge>Selected</Badge>
              ) : (
                <Button
                  variant="secondary"
                  onClick={() =>
                    selectWorkspace(project.organization_id, project.id)
                  }
                >
                  Select project
                </Button>
              ),
          },
        ]}
      />
      {role === "Super Admin" && (
        <CompanyBillingDraft
          key={selection.companyId}
          organizationId={selection.companyId}
          projects={projects}
        />
      )}
      <p className="info-note">
        Project identity, access, machinery and Daily Work are synced. Other
        operational records still remain only in this browser.
      </p>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Add project"
        description="Create a construction site inside the selected company."
      >
        <form
          className="form-fields"
          onSubmit={async (event) => {
            event.preventDefault();
            setError("");
            if (!form.name.trim() || !form.siteName.trim() || !form.location.trim()) {
              setError("Project name, site name and location are required.");
              return;
            }
            setSaving(true);
            try {
              await createProject(form);
              setOpen(false);
              toast.success("Project created.");
            } catch (caught) {
              setError(
                caught instanceof Error ? caught.message : "Unable to create project.",
              );
            } finally {
              setSaving(false);
            }
          }}
        >
          <Field label="Project name" required>
            <input maxLength={200} value={form.name} onChange={(event) => set("name", event.target.value)} />
          </Field>
          <Field label="Site name" required>
            <input maxLength={200} value={form.siteName} onChange={(event) => set("siteName", event.target.value)} />
          </Field>
          <Field label="Location" required>
            <input maxLength={200} value={form.location} onChange={(event) => set("location", event.target.value)} />
          </Field>
          <Field label="Start date" required>
            <input type="date" value={form.startDate} onChange={(event) => set("startDate", event.target.value)} />
          </Field>
          <Field label="Description">
            <textarea maxLength={2000} value={form.description} onChange={(event) => set("description", event.target.value)} />
          </Field>
          {error && <p className="error-message">{error}</p>}
          <div className="form-actions">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Creating…" : "Create project"}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

function CompanyBillingDraft({
  organizationId,
  projects,
}: {
  organizationId: string;
  projects: Array<{ id: string; name: string }>;
}) {
  const { supabase } = useStore();
  const [rows, setRows] = useState<Array<{ project_id: string; status: string }>>([]);
  const [account, setAccount] = useState<{
    status: string;
    enforcement_started_at: string | null;
    renewal_at: string | null;
    paid_through: string | null;
  } | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [busy, setBusy] = useState("");
  const [loadedAt, setLoadedAt] = useState(0);

  const refresh = useCallback(async (isCurrent: () => boolean) => {
    try {
      const [selections, billingAccount] = await Promise.all([
        supabase.from("company_billing_site_selections")
          .select("project_id, status").eq("organization_id", organizationId),
        supabase.from("company_billing_accounts")
          .select("status, enforcement_started_at, renewal_at, paid_through")
          .eq("organization_id", organizationId)
          .maybeSingle(),
      ]);
      if (!isCurrent()) return;
      if (selections.error || billingAccount.error) throw new Error("Billing draft read failed.");
      setRows(selections.data ?? []);
      setAccount(billingAccount.data);
      setLoadedAt(Date.now());
      setState("ready");
    } catch {
      if (isCurrent()) setState("error");
    }
  }, [organizationId, supabase]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void refresh(() => active);
    });
    return () => { active = false; };
  }, [refresh]);

  const paidCount = rows.filter((row) => row.status === "paid").length;
  const requestedCount = rows.filter((row) => row.status === "requested").length;
  const selectedCount = paidCount + requestedCount;
  const currency = (paise: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency", currency: "INR", maximumFractionDigits: 0,
    }).format(paise / 100);
  const renewal = account?.renewal_at ? new Date(account.renewal_at) : null;
  const activeBilling = Boolean(
    account?.paid_through && new Date(account.paid_through).getTime() > loadedAt,
  );
  const addition = activeBilling && renewal && requestedCount > 0
    ? (() => {
        try { return midCycleAdditionQuote(paidCount, requestedCount, renewal); }
        catch { return null; }
      })()
    : null;

  return (
    <section className="content-section" aria-label="Company billing draft">
      <h2>Plan your paid sites</h2>
      <p>
        Choose which sites you want to include. This saves a request only: no
        site is activated or deactivated, and current site access is unchanged.
        {process.env.NEXT_PUBLIC_RAZORPAY_TEST_CHECKOUT_ENABLED === "true"
          ? " You can separately try the Razorpay Test Mode checkout below."
          : " Checkout is currently unavailable."}
      </p>
      {state === "loading" && <p role="status">Loading billing choices…</p>}
      {state === "error" && (
        <p role="alert">
          Billing choices could not be loaded. <Button type="button" onClick={() => { setState("loading"); void refresh(() => true); }}>Try again</Button>
        </p>
      )}
      {state === "ready" && (
        <>
          <div className="site-checkboxes cloud-access-checkboxes">
            {projects.map((project) => {
              const row = rows.find((item) => item.project_id === project.id);
              return (
                <label key={project.id}>
                  <input
                    type="checkbox"
                    checked={row?.status === "paid" || row?.status === "requested"}
                    disabled={Boolean(busy) || row?.status === "paid"}
                    onChange={async (event) => {
                      setBusy(project.id);
                      try {
                        const { error } = await supabase.rpc(
                          "set_company_billing_site_request", {
                            target_project_id: project.id,
                            requested: event.target.checked,
                          },
                        );
                        if (error) throw error;
                        await refresh(() => true);
                      } catch {
                        toast.error("This site choice could not be saved.");
                        await refresh(() => true);
                      } finally {
                        setBusy("");
                      }
                    }}
                  />
                  {project.name}{row?.status === "paid" ? " (paid slot)" : ""}
                </label>
              );
            })}
          </div>
          <p>Planned monthly company total: {currency(monthlyCompanyTotalPaise(selectedCount))} including GST.</p>
          {process.env.NEXT_PUBLIC_RAZORPAY_TEST_CHECKOUT_ENABLED === "true" &&
            requestedCount > 0 && paidCount === 0 && !activeBilling &&
            (!account || (account.status === "draft" && !account.enforcement_started_at)) && (
              <RazorpayTestCheckout
                organizationId={organizationId}
                siteCount={requestedCount}
                disabled={Boolean(busy)}
                onBusyChange={(checkoutBusy) => setBusy(checkoutBusy ? "checkout" : "")}
              />
            )}
          {addition ? (
            <p>
              Proposed immediate addition charge: {currency(addition.immediateChargePaise)}.
              Next shared renewal: {new Date(addition.nextRenewalAt).toLocaleDateString("en-IN")}
              {" "}at {currency(addition.nextMonthlyTotalPaise)}.
            </p>
          ) : (
            <p className="muted">An immediate addition charge and next renewal date cannot be confirmed until a company subscription is active.</p>
          )}
        </>
      )}
    </section>
  );
}

export function CloudMySites() {
  const { workspace, selection, selectWorkspace } = useStore();
  return (
    <>
      <PageHeading
        title="My Sites"
        description="Open a construction site assigned to your account."
      />
      <Table
        rows={workspace.projects}
        empty="No construction sites assigned yet."
        columns={[
          { title: "Construction site", render: (project) => <strong>{project.name}</strong> },
          { title: "Site", render: (project) => project.site_name },
          { title: "Location", render: (project) => project.location },
          {
            title: "Actions",
            render: (project) =>
              project.id === selection.projectId ? (
                <Badge>Selected</Badge>
              ) : (
                <Link
                  className="btn btn-secondary"
                  href="/dashboard"
                  onClick={() =>
                    selectWorkspace(project.organization_id, project.id)
                  }
                >
                  Open site
                </Link>
              ),
          },
        ]}
      />
    </>
  );
}

export function CloudUserManagement() {
  const {
    workspace,
    selection,
    setProjectAccess,
    createEmployeeInvitation,
    approveEmployeeMembership,
    deactivateEmployeeMembership,
    refreshWorkspace,
  } = useStore();
  const [saving, setSaving] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteCode, setInviteCode] = useState({ companyId: "", value: "" });
  const [inviteError, setInviteError] = useState("");
  const [approving, setApproving] = useState("");
  const [deactivating, setDeactivating] = useState("");
  const [selectedProjects, setSelectedProjects] = useState<string[]>([]);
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
  return (
    <>
      <PageHeading
        title="User Management"
        description="Invite Employees, approve their requests and choose which sites they can open."
      />
      <section className="content-section">
        <h2>Invite an Employee</h2>
        <p>
          Enter the email they will verify at signup. Share the invitation code
          with them privately; it expires after seven days.
        </p>
        <form
          className="access-form"
          onSubmit={async (event) => {
            event.preventDefault();
            setInviteError("");
            setInviteCode({ companyId: "", value: "" });
            setSaving("invite");
            try {
              const companyId = selection.companyId;
              const code = await createEmployeeInvitation(inviteEmail);
              setInviteCode({ companyId, value: code });
              toast.success("Invitation ready to share.");
            } catch (caught) {
              setInviteError(
                caught instanceof Error
                  ? caught.message
                  : "Unable to invite Employee.",
              );
            } finally {
              setSaving("");
            }
          }}
        >
          <Field label="Employee email" required>
            <input
              type="email"
              autoComplete="off"
              maxLength={320}
              value={inviteEmail}
              onChange={(event) => setInviteEmail(event.target.value)}
            />
          </Field>
          {inviteError && (
            <p className="error-message" role="alert">
              {inviteError}
            </p>
          )}
          <Button
            type="submit"
            disabled={saving === "invite" || !inviteEmail.trim()}
          >
            {saving === "invite" ? "Preparing…" : "Create invitation"}
          </Button>
        </form>
        {inviteCode.value && inviteCode.companyId === selection.companyId && (
          <Field label="Invitation code">
            <input
              readOnly
              value={inviteCode.value}
              onFocus={(event) => event.target.select()}
            />
          </Field>
        )}
      </section>
      <section className="content-section">
        <h2>Pending Employee requests</h2>
        <Button
          type="button"
          variant="secondary"
          onClick={() => void refreshWorkspace()}
        >
          Refresh requests
        </Button>
        <Table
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
                    setSelectedProjects([]);
                  }}
                >
                  Choose projects
                </Button>
              ),
            },
          ]}
        />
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
            <Button
              type="button"
              disabled={saving === "approve" || selectedProjects.length === 0}
              onClick={async () => {
                setSaving("approve");
                try {
                  await approveEmployeeMembership(approving, selectedProjects);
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
      <h2>Approved Employees</h2>
      <Table
        rows={employees}
        empty="No approved employees belong to this company yet."
        columns={[
          {
            title: "Employee",
            render: (membership) => (
              <div>
                <strong>{membership.profile?.full_name ?? "Employee"}</strong>
                <small className="cell-sub">
                  {membership.profile?.username ?? membership.profile_id}
                </small>
              </div>
            ),
          },
          {
            title: "Project access",
            render: (membership) => (
              <div className="site-checkboxes cloud-access-checkboxes">
                {projects.map((project) => {
                  const assignment = workspace.projectMemberships.find(
                    (row) =>
                      row.project_id === project.id &&
                      row.profile_id === membership.profile_id,
                  );
                  const key = `${membership.profile_id}:${project.id}`;
                  return (
                    <label key={project.id}>
                      <input
                        type="checkbox"
                        checked={assignment?.status === "active"}
                        disabled={saving === key}
                        onChange={async (event) => {
                          setSaving(key);
                          try {
                            await setProjectAccess(
                              membership.profile_id,
                              project.id,
                              event.target.checked,
                            );
                            toast.success("Project access updated.");
                          } catch (caught) {
                            toast.error(
                              caught instanceof Error
                                ? caught.message
                                : "Unable to update access.",
                            );
                          } finally {
                            setSaving("");
                          }
                        }}
                      />
                      {project.name}
                    </label>
                  );
                })}
              </div>
            ),
          },
          {
            title: "Account access",
            render: (membership) => (
              <Button
                type="button"
                variant="danger"
                disabled={Boolean(saving)}
                onClick={() => setDeactivating(membership.id)}
              >
                Deactivate Employee
              </Button>
            ),
          },
        ]}
      />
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
