"use client";

import { ReportingDateRange } from "./reporting-period";
import { PageHeading } from "./ui";
import { useEffect } from "react";
import { useLegacyHistory } from "./tracking-display";
import { useRegisterReport } from "./report-export";

export function RegisterHeader({ title, description, dateControl, summary = false }: {
  title: string; description: string; dateControl?: React.ReactNode; summary?: boolean;
}) {
  const report = useRegisterReport();
  const setReportHeader = useLegacyHistory() ? undefined : report?.setHeader;
  const dated = dateControl !== null;
  useEffect(() => {
    if (!summary) setReportHeader?.({ title, dated });
  }, [setReportHeader, summary, title, dated]);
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
  const report = useRegisterReport();
  const setExportTarget = useLegacyHistory() ? undefined : report?.setTarget;
  return <>
    {(search || searchAside || action || secondaryActions || setExportTarget) && <div className="register-toolbar">
      {search && <div className="register-toolbar-search">{search}</div>}
      {searchAside}
      {(setExportTarget || secondaryActions || action) && <div className="register-toolbar-actions">
        {setExportTarget && <div className="register-export-target" ref={setExportTarget} />}{secondaryActions}{action}
      </div>}
    </div>}
    {filters && <div className="filters register-extra-filters">{filters}</div>}
  </>;
}
