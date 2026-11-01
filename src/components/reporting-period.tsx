"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { defaultReportingPeriod, parseReportingPeriod, reportingRange, selectedReportingRange, type ReportingPeriod } from "@/lib/reporting-period";
import { useKolkataToday, useSiteDateBoundary } from "./site-date-boundary";
import { DateRange } from "./filters";

type ReportingContextValue = {
  period: ReportingPeriod;
  from: string;
  to: string;
  now: string;
  ready: boolean;
  minimumDate: string | null;
  outsideBoundary: boolean;
  loading: boolean;
  error: string | null;
  retry: () => void;
  setPeriod: (next: ReportingPeriod) => void;
};

const ReportingContext = createContext<ReportingContextValue | null>(null);

export function ReportingPeriodProvider({ actorId, companyId, projectId, mode, active = true, children }: {
  actorId: string;
  companyId: string;
  projectId: string;
  mode: string;
  active?: boolean;
  children?: React.ReactNode;
}) {
  const storageKey = `constat.reporting-period.v1.${mode}.${actorId}`;
  const [period, setPeriod] = useState<ReportingPeriod>(() => {
    if (typeof window === "undefined") return defaultReportingPeriod;
    try { return parseReportingPeriod(window.localStorage.getItem(storageKey)); }
    catch { return defaultReportingPeriod; }
  });
  const now = useKolkataToday();
  const boundary = useSiteDateBoundary(projectId, mode, actorId, companyId, active);
  const { from, to } = reportingRange(period, now, boundary.minimumDate);
  const outsideBoundary = period.preset === "Custom" && !!boundary.minimumDate && !!period.to && period.to < boundary.minimumDate;
  useEffect(() => {
    try { window.localStorage.setItem(storageKey, JSON.stringify(period)); }
    catch { /* Browsing without persistent storage still keeps the in-memory selection. */ }
  }, [period, storageKey]);
  return (
    <ReportingContext.Provider value={{
      period, from, to, now, ready: boundary.ready, minimumDate: boundary.minimumDate, outsideBoundary,
      loading: boundary.showLoading, error: boundary.error, retry: boundary.retry, setPeriod,
    }}>
      {children}
    </ReportingContext.Provider>
  );
}

export function useReportingPeriod() {
  const value = useContext(ReportingContext);
  if (!value) throw new Error("Reporting period unavailable.");
  return value;
}

export function ReportingPeriodGate({ children }: { children: React.ReactNode }) {
  const period = useReportingPeriod();
  if (period.ready) return children;
  return (
    <div className="panel loading" role={period.error ? "alert" : "status"}>
      <p>{period.error ?? "Loading reporting dates…"}</p>
      {period.error && <button type="button" className="text-link" onClick={period.retry}>Retry date options</button>}
    </div>
  );
}

export function ReportingDateRange({ compact = false, summary = false }: { compact?: boolean; summary?: boolean }) {
  const period = useReportingPeriod();
  const selected = selectedReportingRange(period.period, period);
  return <DateRange
    bounded
    compact={compact}
    summary={summary}
    minimumDate={period.minimumDate}
    currentDay={period.now}
    disabled={!period.ready}
    loading={period.loading}
    from={selected.from}
    to={selected.to}
    reportingPeriod={period.period}
    onReportingPeriodChange={period.setPeriod}
    onChange={() => {}}
  />;
}
