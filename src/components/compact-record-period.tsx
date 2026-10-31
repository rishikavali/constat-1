import { ReportingDateRange } from "./reporting-period";

export function CompactRecordPeriod() {
  return <div className="dashboard-toolbar compact-record-period">
    <h2 className="period-label">Selected period</h2>
    <div className="dashboard-date-options"><ReportingDateRange compact summary /></div>
  </div>;
}
