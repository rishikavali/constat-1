"use client";

import { ReportingDateRange } from "./reporting-period";
import { PageHeading } from "./ui";
import { CalendarDays, ChevronDown } from "lucide-react";

export function RegisterHeader({ title, description, dateControl }: {
  title: string; description: string; dateControl?: React.ReactNode;
}) {
  return <header className="register-header">
    <PageHeading title={title} description={description} hideIcon
      action={dateControl !== null && <div className="register-date-control">
        {dateControl === undefined ? <><CalendarDays size={16} className="register-native-calendar" aria-hidden="true" />
          <ChevronDown size={14} className="register-native-chevron" aria-hidden="true" />
          <ReportingDateRange compact summary compactTrigger /></> : dateControl}
      </div>} />
  </header>;
}

export function RegisterToolbar({ search, action, filters, searchClassName = "" }: {
  search?: React.ReactNode; action?: React.ReactNode; filters?: React.ReactNode; searchClassName?: string;
}) {
  return <>
    {(search || action) && <div className="register-toolbar compact-record-controls">
      <div className={`compact-record-filters ${searchClassName}`}>{search}</div>
      {action}
    </div>}
    {filters && <div className="filters register-extra-filters">{filters}</div>}
  </>;
}
