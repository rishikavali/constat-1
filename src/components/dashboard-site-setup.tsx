"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, ChevronRight, ChevronUp, ClipboardCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useContext, useState } from "react";
import { withRegisterSite } from "@/lib/register-links";
import { siteSetupProgress } from "@/lib/site-setup";
import { CloudDomainGate } from "./cloud-domain";
import { SiteReadOnlyContext } from "./site-read-only";
import { useStore } from "./store";
import { Button } from "./ui";

export function SiteSetupAction({ companyId, projectId }: { companyId: string; projectId: string }) {
  const readOnly = useContext(SiteReadOnlyContext);
  const { selectWorkspace } = useStore();
  const router = useRouter();
  return <Button role="menuitem" type="button" variant="secondary" disabled={readOnly} onClick={() => {
    selectWorkspace(companyId, projectId);
    router.push("/dashboard#site-setup");
  }}>Site setup checklist</Button>;
}

export function DashboardSiteSetup({ projectId }: { projectId: string }) {
  const { db, role, readOnly } = useStore();
  const site = db.projects.find(project => project.id === projectId);
  if (role !== "Super Admin" || readOnly || site?.status !== "Active") return null;

  return <div className="dashboard-site-setup" id="site-setup">
    <CloudDomainGate domains={["customTracking", "machinery", "workforce", "materials", "costs", "issues"]}>
      <SiteSetupForSite projectId={projectId} />
    </CloudDomainGate>
  </div>;
}

function SiteSetupForSite({ projectId }: { projectId: string }) {
  const { mode, db, workspace, selection, users, memberships, cloudDailyWork, refreshDailyWork } = useStore();
  if (mode === "supabase" && (cloudDailyWork.projectId !== projectId || cloudDailyWork.organizationId !== selection.companyId || cloudDailyWork.loading)) {
    return <p className="hint" role="status">Checking site setup…</p>;
  }
  if (mode === "supabase" && cloudDailyWork.error) {
    return <div className="info-note" role="alert">
      <p>Site setup could not be checked.</p>
      <Button type="button" variant="secondary" onClick={refreshDailyWork}>Try again</Button>
    </div>;
  }
  const grants = mode === "supabase"
    ? workspace.organizationMemberships.flatMap(employee => {
        if (employee.organization_id !== selection.companyId || employee.role !== "employee" || employee.status !== "approved") return [];
        return workspace.projectMemberships.filter(assignment =>
          assignment.organization_id === employee.organization_id && assignment.profile_id === employee.profile_id &&
          assignment.project_id === projectId && assignment.status === "active",
        ).map(assignment => ({ viewIds: assignment.tracking_view_metric_ids, editIds: assignment.tracking_metric_ids }));
      })
    : memberships.filter(assignment =>
        assignment.projectId === projectId && assignment.status === "active" &&
        users.some(user => user.id === assignment.userId && user.role === "employee" && user.status === "approved"),
      ).map(assignment => ({
        viewIds: assignment.trackingViewMetricIds ?? assignment.trackingMetricIds ?? [],
        editIds: assignment.trackingMetricIds ?? [],
      }));
  return <SiteSetupChecklist projectId={projectId} progress={siteSetupProgress(db, projectId, grants)} />;
}

function SiteSetupChecklist({ projectId, progress }: {
  projectId: string;
  progress: ReturnType<typeof siteSetupProgress>;
}) {
  const [expanded, setExpanded] = useState(false);
  const steps = [
    {
      title: "Add your team",
      description: "Assign an employee and give them access to the registers they’ll use.",
      done: progress.employeesReady,
      action: <Link href={withRegisterSite("/users", projectId)} className="btn btn-primary">Manage team</Link>,
    },
    {
      title: "Choose what to track",
      description: progress.trackingConfigured ? "The registers for this site are configured." : "Review the enabled registers in Tracking setup.",
      done: progress.trackingConfigured,
      action: <Link href={withRegisterSite("/custom-tracking", projectId)} className="btn btn-secondary">Tracking setup</Link>,
    },
    {
      title: "Add items for your registers",
      description: "Add the machines, work items, or Stores items your team will use.",
      done: !progress.missingLists.length,
      action: <SetupItemsAction lists={progress.missingLists} projectId={projectId} />,
    },
    {
      title: "Record your first entry",
      description: progress.firstEntrySaved ? "The first entry is saved for this site." : "Ask an employee to save a record on mobile.",
      done: progress.firstEntrySaved,
      action: <span className="site-setup-status">Awaiting entry</span>,
    },
  ];
  const count = steps.filter(step => step.done).length;
  const complete = count === steps.length;
  const countLabel = `${count} of ${steps.length} steps complete`;

  return <section className={`panel site-setup-card${complete ? " is-complete" : ""}`} aria-labelledby="site-setup-title">
    <header className="site-setup-header">
      <div className="site-setup-heading">
        <span className="site-setup-icon" aria-hidden="true">{complete ? <Check size={14} /> : <ClipboardCheck size={16} />}</span>
        <h2 id="site-setup-title">{complete ? "Site setup complete" : "Set up this site"}</h2>
      </div>
      {complete ? <Button type="button" variant="secondary" aria-expanded={expanded} aria-controls="site-setup-steps"
        onClick={() => setExpanded(value => !value)}>
        {expanded ? "Hide checklist" : "View checklist"}
        {expanded ? <ChevronUp size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
      </Button> : <div className="site-setup-progress">
        <span className="site-setup-status">{countLabel}</span>
        <div className="site-setup-track" role="progressbar" aria-label="Site setup progress"
          aria-valuenow={count} aria-valuemin={0} aria-valuemax={steps.length} aria-valuetext={countLabel}>
          <div style={{ width: `${count / steps.length * 100}%` }} />
        </div>
      </div>}
    </header>
    <ol className="site-setup-steps" id="site-setup-steps" hidden={complete && !expanded}>
      {steps.map(({ title, description, done, action }, index) => <li key={title}>
        <span className={`site-setup-step-icon${done ? " is-done" : ""}`} aria-hidden="true">
          {done ? <Check size={12} /> : index + 1}
        </span>
        <div className="site-setup-step-copy"><h3>{title}</h3><p>{description}</p></div>
        <div className="site-setup-step-action">{done ? <span className="site-setup-status">Done</span> : action}</div>
      </li>)}
    </ol>
  </section>;
}

function SetupItemsAction({ lists, projectId }: {
  lists: ReturnType<typeof siteSetupProgress>["missingLists"];
  projectId: string;
}) {
  if (!lists.length) return null;
  if (lists.length === 1) return <Link className="btn btn-secondary" href={withRegisterSite(lists[0].href, projectId)}>
    Add items <ChevronRight size={12} aria-hidden="true" />
  </Link>;
  return <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger asChild>
      <Button type="button" variant="secondary">Add items <ChevronRight size={12} aria-hidden="true" /></Button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content className="compact-record-menu" align="end" sideOffset={6}>
        {lists.map(list => <DropdownMenu.Item key={list.href} asChild>
          <Link href={withRegisterSite(list.href, projectId)}>{list.label}</Link>
        </DropdownMenu.Item>)}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>;
}
