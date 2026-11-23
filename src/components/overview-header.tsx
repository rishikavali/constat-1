"use client";

import { ReportingDateRange } from "./reporting-period";
import { PageHeading } from "./ui";

export function RegisterHeader({ title, description, dateControl, summary = false }: {
  title: string; description: string; dateControl?: React.ReactNode; summary?: boolean;
}) {
  return <header className={summary ? "register-header" : "register-header records-heading"}>
    <PageHeading title={title} description={description} hideIcon
      titleLabel={<span className="workspace-page-label">{summary ? "Summary" : "Records"}</span>}
      action={dateControl !== null && <div className="register-date-control">
        {dateControl === undefined ? <ReportingDateRange /> : dateControl}
      </div>} />
  </header>;
}

export function RegisterToolbar({ search, searchAside, action, secondaryActions, filters }: {
  search?: React.ReactNode; searchAside?: React.ReactNode; action?: React.ReactNode; secondaryActions?: React.ReactNode; filters?: React.ReactNode;
}) {
  return <>
    {(search || searchAside || action || secondaryActions) && <div className="register-toolbar">
      {search && <div className="register-toolbar-search">{search}</div>}
      {searchAside}
      {(secondaryActions || action) && <div className="register-toolbar-actions">
        {secondaryActions}{action}
      </div>}
    </div>}
    {filters && <div className="filters register-extra-filters">{filters}</div>}
  </>;
}
