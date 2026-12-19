"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, ChevronRight, ChevronUp, ClipboardCheck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useContext, useState } from "react";
import { withRegisterSite } from "@/lib/register-links";
import { siteSetupProgress } from "@/lib/site-setup";
import { CloudDomainGate } from "./cloud-domain";
import { replaceRegisterQuery } from "./register-navigation";
import { SiteReadOnlyContext } from "./site-read-only";
import { useStore } from "./store";
import { Button } from "./ui";
import { AddMaterialButton } from "./add-material";

export function SiteSetupAction({ companyId, projectId, menuItem = false }: {
  companyId: string; projectId: string; menuItem?: boolean;
}) {
  const readOnly = useContext(SiteReadOnlyContext);
  const { selectWorkspace } = useStore();
  const router = useRouter();
  if (!menuItem && readOnly) return null;
  return <Button role={menuItem ? "menuitem" : undefined} type="button" variant="secondary" disabled={readOnly} onClick={() => {
    selectWorkspace(companyId, projectId);
    router.push(`/dashboard?siteSetup=${encodeURIComponent(projectId)}`);
  }}>{menuItem ? "View checklist" : "Site setup"}</Button>;
}

export function DashboardSiteSetup({ projectId }: { projectId: string }) {
  const { db, role, readOnly } = useStore();
  const explicitVisit = useSearchParams().get("siteSetup") === projectId;
  const site = db.projects.find(project => project.id === projectId);
  if (role !== "Super Admin" || readOnly || site?.status !== "Active") return null;

  return <CloudDomainGate domains={["customTracking", "machinery", "workforce", "materials", "costs", "issues"]}
    showFeedback={explicitVisit}>
    <SiteSetupForSite projectId={projectId} explicitVisit={explicitVisit} />
  </CloudDomainGate>;
}

function SiteSetupForSite({ projectId, explicitVisit }: { projectId: string; explicitVisit: boolean }) {
  const { mode, db, workspace, selection, user, users, memberships, cloudDailyWork, refreshDailyWork } = useStore();
  if (mode === "supabase" && (cloudDailyWork.projectId !== projectId || cloudDailyWork.organizationId !== selection.companyId || cloudDailyWork.loading)) {
    return explicitVisit ? <p className="hint" role="status">Checking site setup…</p> : null;
  }
  if (mode === "supabase" && cloudDailyWork.error) {
    return explicitVisit ? <div className="info-note" role="alert">
      <p>Site setup could not be checked.</p>
      <Button type="button" variant="secondary" onClick={refreshDailyWork}>Try again</Button>
    </div> : null;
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
  const storageKey = user?.id ? `constat.dashboard-site-setup.v1.${mode}.${user.id}.${projectId}` : null;
  return <SiteSetupChecklist key={storageKey} storageKey={storageKey} projectId={projectId}
    progress={siteSetupProgress(db, projectId, grants)} explicitVisit={explicitVisit} />;
}

function SiteSetupChecklist({ projectId, progress, explicitVisit, storageKey }: {
  projectId: string;
  progress: ReturnType<typeof siteSetupProgress>;
  explicitVisit: boolean;
  storageKey: string | null;
}) {
  const [manualExpanded, setManualExpanded] = useState<boolean | null>(() => {
    if (!storageKey || typeof window === "undefined") return null;
    try {
      const saved = window.localStorage.getItem(storageKey);
      return saved === "expanded" ? true : saved === "collapsed" ? false : null;
    } catch { return null; }
  });
  const lists = progress.missingLists.length ? progress.missingLists : progress.itemLists;
  const steps = [
    {
      title: "Add your team",
      description: "Assign an employee and give them access to the registers they’ll use.",
      done: progress.employeesReady,
      href: "/users",
    },
    {
      title: "Choose what to track",
      description: progress.trackingConfigured ? "The registers for this site are configured." : "Review the enabled registers in Tracking setup.",
      done: progress.trackingConfigured,
      href: "/custom-tracking",
    },
    {
      title: "Add items for your registers",
      description: "Add the materials, machines, work items, or Stores items your team will use.",
      done: !progress.missingLists.length,
      href: lists.length > 1 ? null : lists[0]?.href ?? "/custom-tracking",
      addMaterial: progress.missingLists.length === 1 && lists[0].label === "Materials",
    },
    {
      title: "Record your first entry",
      description: progress.firstEntrySaved ? "The first entry is saved for this site." : "Open On site to record the day’s activity.",
      done: progress.firstEntrySaved,
      href: "/on-site",
    },
  ];
  const count = steps.filter(step => step.done).length;
  const complete = count === steps.length;
  const countLabel = `${count} of ${steps.length} steps complete`;
  // My Sites can open even a completed checklist without changing Dashboard defaults.
  if (complete && !explicitVisit) return null;
  const expanded = explicitVisit || (manualExpanded ?? count === 0);
  const Chevron = expanded ? ChevronUp : ChevronDown;
  function toggle() {
    if (explicitVisit) replaceRegisterQuery(params => params.delete("siteSetup"));
    if (complete) return;
    setManualExpanded(!expanded);
    if (storageKey) {
      try { window.localStorage.setItem(storageKey, expanded ? "collapsed" : "expanded"); }
      catch { /* Keep the choice for this visit if browser storage is unavailable. */ }
    }
  }

  const details = expanded ? <section id="site-setup" className={`panel site-setup-card${complete ? " is-complete" : ""}`} aria-labelledby="site-setup-title">
    <header className="site-setup-header">
      <div className="site-setup-heading">
        <span className="site-setup-icon" aria-hidden="true">{complete ? <Check size={14} /> : <ClipboardCheck size={16} />}</span>
        <h2 id="site-setup-title">{complete ? "Site setup complete" : "Set up this site"}</h2>
      </div>
      <div className="site-setup-progress">
        <span className="site-setup-status">{countLabel}</span>
        <div className="site-setup-track" role="progressbar" aria-label="Site setup progress"
          aria-valuenow={count} aria-valuemin={0} aria-valuemax={steps.length} aria-valuetext={countLabel}>
          <div style={{ width: `${count / steps.length * 100}%` }} />
        </div>
      </div>
    </header>
    <ol className="site-setup-steps">
      {steps.map(({ title, description, done, href, addMaterial }, index) => <li key={title}>
        <span className={`site-setup-step-icon${done ? " is-done" : ""}`} aria-hidden="true">
          {done ? <Check size={12} /> : index + 1}
        </span>
        <div className="site-setup-step-copy">
          <h3>{href ? <Link href={withRegisterSite(href, projectId)}>{title} <ChevronRight size={14} aria-hidden="true" /></Link>
            : <SetupItemsMenu title={title} lists={lists} projectId={projectId} />}</h3>
          <p>{description}</p>
        </div>
        {done && <span className="site-setup-status">Done</span>}
        {addMaterial && <AddMaterialButton projectId={projectId} />}
      </li>)}
    </ol>
  </section> : <span className="site-setup-status">{countLabel}</span>;

  return <div className="dashboard-site-setup">
    <button type="button" className="site-setup-shortcut" aria-expanded={expanded} onClick={toggle}>
      <ClipboardCheck size={15} aria-hidden="true" /> Site setup <Chevron size={14} aria-hidden="true" />
    </button>
    {details}
  </div>;
}

function SetupItemsMenu({ title, lists, projectId }: {
  title: string;
  lists: ReturnType<typeof siteSetupProgress>["missingLists"];
  projectId: string;
}) {
  return <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger>
      {title} <ChevronDown size={14} aria-hidden="true" />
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
