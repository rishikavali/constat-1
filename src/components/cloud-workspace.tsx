"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Building2, FolderKanban, Plus, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { today, displayDate } from "@/lib/format";
import { AuthGuard } from "./auth-guard";
import { PublicBrand } from "./public-brand";
import { useStore } from "./store";
import { Badge, Button, Field, Modal, PageHeading, Table } from "./ui";

export function CompanyOnboarding() {
  const { createOrganization, logout, user } = useStore();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const router = useRouter();
  return (
    <AuthGuard>
      <main className="status-page onboarding-page" id="main-content">
        <PublicBrand />
        <section className="status-card onboarding-card">
          <Building2 size={32} />
          <span className="eyebrow">COMPANY SETUP</span>
          <h1>Create your company.</h1>
          <p>
            This becomes your private ConStat workspace. You will be its Super
            Admin and can create the first project next.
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
            {error && <p className="error-message">{error}</p>}
            <Button type="submit" disabled={saving}>
              {saving ? "Creating company…" : "Create company"}
            </Button>
          </form>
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
          <ShieldCheck size={16} /> Company ownership and project access are
          enforced by Supabase. Machinery and Daily Work sync after setup;
          other operational records remain in this browser for now.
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
  const { workspace, selection, setProjectAccess } = useStore();
  const [saving, setSaving] = useState("");
  const projects = workspace.projects.filter(
    (project) => project.organization_id === selection.companyId,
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
        description="Control which company employees can open each construction site."
      />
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
        ]}
      />
      <p className="info-note">
        Employee invitations and company-membership approval are not part of
        this Phase 2 slice. Existing approved company members can be assigned
        here.
      </p>
    </>
  );
}
