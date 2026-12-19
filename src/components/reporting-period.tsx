"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { CalendarDays, Check, ChevronDown } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { replaceRegisterLocation } from "./register-navigation";
import { dashboardPresetRange, isCalendarDay } from "@/lib/dashboard-date-range";
import { displayDate, shortDate } from "@/lib/format";
import { dashboardStandingRange, defaultDashboardStandingPeriod, defaultReportingPeriod, linkedReportingPeriod, parseDashboardStandingPeriod, parseReportingPeriod, reportingRange, selectedReportingRange, withReportingPeriod, type ReportingPeriod, type ReportingPreset } from "@/lib/reporting-period";
import { useKolkataToday, useSiteDateBoundary } from "./site-date-boundary";
import { CustomReportingRangeDialog } from "./custom-reporting-range-dialog";

type ReportingContextValue = {
  projectId: string;
  period: ReportingPeriod;
  from: string;
  to: string;
  now: string;
  ready: boolean;
  minimumDate: string | null;
  outsideBoundary: boolean;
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
      projectId, period, from, to, now, ready: boundary.ready, minimumDate: boundary.minimumDate, outsideBoundary,
      error: boundary.error, retry: boundary.retry, setPeriod,
    }}>
      {children}
    </ReportingContext.Provider>
  );
}

export function DashboardStandingPeriodProvider({ actorId, projectId, mode, demoStartDate, children }: {
  actorId: string;
  projectId: string;
  mode: string;
  demoStartDate?: string;
  children: React.ReactNode;
}) {
  const outer = useReportingPeriod();
  const storageKey = `constat.dashboard-standing-period.v1.${mode}.${actorId}.${projectId}`;
  const [period, setPeriod] = useState<ReportingPeriod>(() => {
    if (typeof window === "undefined") return defaultDashboardStandingPeriod;
    try { return parseDashboardStandingPeriod(window.localStorage.getItem(storageKey)); }
    catch { return defaultDashboardStandingPeriod; }
  });
  const start = mode === "demo"
    ? demoStartDate && isCalendarDay(demoStartDate) && demoStartDate <= outer.now ? demoStartDate : null
    : outer.minimumDate;
  const ready = outer.ready && !!start;
  const error = outer.error ?? (outer.ready && !start ? "The site's reporting start date is unavailable." : null);
  const { from, to } = dashboardStandingRange(period, outer.now, start);
  useEffect(() => {
    try { window.localStorage.setItem(storageKey, JSON.stringify(period)); }
    catch { /* The selection remains available during this Dashboard visit. */ }
  }, [period, storageKey]);
  return <ReportingContext.Provider value={{
    ...outer, period, from, to, ready, minimumDate: start,
    outsideBoundary: period.preset === "Custom" && !!start && !!period.to && period.to < start,
    error, setPeriod,
  }}>{children}</ReportingContext.Provider>;
}

export function useReportingPeriod() {
  const value = useContext(ReportingContext);
  if (!value) throw new Error("Reporting period unavailable.");
  return value;
}

export function LinkedReportingPeriodProvider({ children }: { children: React.ReactNode }) {
  const params = useSearchParams();
  const parent = useReportingPeriod();
  const period = linkedReportingPeriod(params);
  if (!period) return <ReportingContext.Provider value={parent}>{children}</ReportingContext.Provider>;
  const { from, to } = reportingRange(period, parent.now, parent.minimumDate);
  return <ReportingContext.Provider value={{
    ...parent, period, from, to,
    outsideBoundary: !!from && !!to && from > to,
    setPeriod: next => replaceRegisterLocation(withReportingPeriod(window.location.href, next)),
  }}>{children}</ReportingContext.Provider>;
}

export function openReportingPeriodSelector() {
  const trigger = [...document.querySelectorAll<HTMLButtonElement>(".register-date-control .dashboard-standing-filter-trigger")]
    .find(button => !button.disabled && button.getClientRects().length > 0);
  if (!trigger) return;
  trigger.focus();
  trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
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

const standardPresets: ReportingPreset[] = ["All time", "7 days", "30 days", "Custom"];

function compactAppliedRange(from: string, to: string) {
  if (from === to) return displayDate(from);
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))}–${displayDate(to)}`;
  const start = from.slice(0, 4) === to.slice(0, 4) ? shortDate(from) : displayDate(from);
  return `${start} – ${displayDate(to)}`;
}

export function ReportingDateRange({ label, includeToday = true, selection, showAppliedDates = false }: {
  label?: string;
  includeToday?: boolean;
  selection?: Pick<ReportingContextValue, "period" | "setPeriod">;
  showAppliedDates?: boolean;
} = {}) {
  const shared = useReportingPeriod();
  const period = selection ? {
    ...shared, ...selection, ...reportingRange(selection.period, shared.now, shared.minimumDate),
  } : shared;
  const selected = selectedReportingRange(period.period, period);
  const { preset } = period.period;
  const isCustom = preset === "Custom";
  // Keep the original selection for editing, even if the site start clips the totals.
  const { from, to } = showAppliedDates && !period.outsideBoundary ? period : selected;
  const [initialRange, setInitialRange] = useState<{ from: string; to: string } | null>(null);
  const openingCustom = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const name = label ? `${label} date range` : "Date range";
  const fullRange = from && to
    ? from === to ? displayDate(from) : `${displayDate(from)} – ${displayDate(to)}`
    : from ? `Since ${displayDate(from)}` : "All recorded dates";
  const presetDates = showAppliedDates && !isCustom && preset !== "All time" && from && to
    ? compactAppliedRange(from, to) : null;
  const triggerText = isCustom && from && to ? compactAppliedRange(from, to)
    : presetDates && (preset === "7 days" || preset === "30 days") ? `Last ${preset}` : preset;
  const openCustom = () => {
    const initial = isCustom && selected.from && selected.to
      ? selected : dashboardPresetRange("Custom", period.minimumDate, period.now);
    openingCustom.current = true;
    setInitialRange(initial);
  };
  const closeCustom = () => {
    setInitialRange(null);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  };

  return <div className="dashboard-standing-period">
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger ref={trigger} className="dashboard-standing-filter-trigger"
        disabled={!period.ready} aria-label={`${name}: ${preset}, ${fullRange}`}>
        <CalendarDays size={16} aria-hidden="true" />
        <span>{triggerText}{presetDates && <span className="muted dashboard-standing-dates"> · {presetDates}</span>}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="dashboard-standing-range-menu" align="end" sideOffset={6} collisionPadding={8}
          aria-label={name}
          onCloseAutoFocus={event => { if (openingCustom.current) { event.preventDefault(); openingCustom.current = false; } }}>
          {(includeToday ? ["Today" as const, ...standardPresets] : standardPresets).map(preset =>
            <DropdownMenu.Item key={preset} className="dashboard-standing-range-option"
              aria-current={period.period.preset === preset ? "true" : undefined}
              onSelect={() => preset === "Custom" ? openCustom() : period.setPeriod({ preset })}>
              <span>{preset}</span>
              {period.period.preset === preset && <Check size={16} aria-hidden="true" />}
            </DropdownMenu.Item>)}
          <div className="dashboard-standing-range-summary">{fullRange}</div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
    {initialRange && <CustomReportingRangeDialog initial={initialRange} max={period.now} onClose={closeCustom}
      onApply={range => { period.setPeriod({ preset: "Custom", ...range }); closeCustom(); }} />}
  </div>;
}

export function DashboardStandingDateRange({ label = "Site standing", showAppliedDates }: { label?: string; showAppliedDates?: boolean }) {
  return <ReportingDateRange label={label} includeToday={false} showAppliedDates={showAppliedDates} />;
}
