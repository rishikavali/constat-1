"use client";

import { ReportingDateRange } from "./reporting-period";
import { PageHeading } from "./ui";

export function OverviewHeader({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return (
    <header className="overview-header">
      <PageHeading title={title} description={description} />
      <div className="overview-header-period">
        <ReportingDateRange compact summary />
        {action}
      </div>
    </header>
  );
}
