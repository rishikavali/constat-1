"use client";

import { ReportingDateRange } from "./reporting-period";
import { PageHeading } from "./ui";

export function OverviewHeader({ title, description, action, showPeriod = true, className = "" }: { title: string; description: string; action?: React.ReactNode; showPeriod?: boolean; className?: string }) {
  return (
    <header className={`overview-header${className ? ` ${className}` : ""}`}>
      <PageHeading title={title} description={description} />
      <div className="overview-header-period">
        {showPeriod && <ReportingDateRange compact summary />}
        {action}
      </div>
    </header>
  );
}
