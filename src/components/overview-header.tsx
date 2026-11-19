"use client";

import { ReportingDateRange } from "./reporting-period";
import { PageHeading } from "./ui";

export function WorkspaceHeaderControls({ action }: { action?: React.ReactNode }) {
  return <div className="workspace-header-controls">
    {action}
    <ReportingDateRange compact summary />
  </div>;
}

export function OverviewHeader({ title, description, action, showPeriod = true, periodControl, className = "" }: { title: string; description: string; action?: React.ReactNode; showPeriod?: boolean; periodControl?: React.ReactNode; className?: string }) {
  return (
    <header className={`overview-header${className ? ` ${className}` : ""}`}>
      <PageHeading title={title} description={description} />
      <div className="overview-header-period workspace-header-controls">
        {action}
        {periodControl ?? (showPeriod && <ReportingDateRange compact summary />)}
      </div>
    </header>
  );
}
