"use client";

import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { CalendarDays, Check, ChevronDown } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { dashboardPresetRange, dateInputError, isCalendarDay } from "@/lib/dashboard-date-range";
import { displayDate, shortDate } from "@/lib/format";
import { dashboardStandingRange, defaultDashboardStandingPeriod, defaultReportingPeriod, linkedReportingPeriod, mobileReportingLabel, parseDashboardStandingPeriod, parseReportingPeriod, reportingRange, selectedReportingRange, type ReportingPeriod, type ReportingPreset } from "@/lib/reporting-period";
import { useKolkataToday, useSiteDateBoundary } from "./site-date-boundary";
import { DateRange } from "./filters";
import { Button, Modal } from "./ui";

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
  allowSiteStart: boolean;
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
      allowSiteStart: false,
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
    loading: !ready && !error, error, setPeriod, allowSiteStart: true,
  }}>{children}</ReportingContext.Provider>;
}

export function useReportingPeriod() {
  const value = useContext(ReportingContext);
  if (!value) throw new Error("Reporting period unavailable.");
  return value;
}

export function useLinkedReportingPeriod(enabled = true) {
  const params = useSearchParams();
  const { setPeriod } = useReportingPeriod();
  const preset = params.get("period");
  const from = params.get("from");
  const to = params.get("to");
  useEffect(() => {
    if (!enabled || !preset) return;
    const linked = linkedReportingPeriod({ get: (name) => name === "period" ? preset : name === "from" ? from : name === "to" ? to : null });
    if (linked) setPeriod(linked);
  }, [enabled, preset, from, to, setPeriod]);
}

export function openReportingPeriodSelector() {
  const visible = (element: HTMLElement) => element.getClientRects().length > 0;
  const mobile = [...document.querySelectorAll<HTMLButtonElement>(".mobile-reporting-trigger")]
    .find((element) => visible(element) && !element.disabled);
  if (mobile) {
    mobile.click();
    return;
  }
  const desktop = [...document.querySelectorAll<HTMLSelectElement>(".reporting-period-desktop select")]
    .find((element) => visible(element) && !element.disabled);
  desktop?.focus();
  try { desktop?.showPicker(); } catch { /* Focus still exposes the native keyboard control. */ }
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

export function ReportingDateRange({ compact = false, summary = false, compactTrigger = false }: {
  compact?: boolean; summary?: boolean; compactTrigger?: boolean;
}) {
  const period = useReportingPeriod();
  const selected = selectedReportingRange(period.period, period);
  return <><DateRange
    bounded
    compact={compact}
    summary={summary}
    className="reporting-period-desktop"
    minimumDate={period.minimumDate}
    currentDay={period.now}
    disabled={!period.ready}
    loading={period.loading}
    from={selected.from}
    to={selected.to}
    reportingPeriod={period.period}
    includeSiteStart={period.allowSiteStart}
    onReportingPeriodChange={period.setPeriod}
    onChange={() => {}}
  /><MobileReportingDateRange period={period} selected={selected} compactTrigger={compactTrigger} /></>;
}

export function DashboardStandingDateRange({ label = "Site standing" }: { label?: string }) {
  const period = useReportingPeriod();
  const selected = selectedReportingRange(period.period, period);
  const [customOpen, setCustomOpen] = useState(false);
  const [draft, setDraft] = useState({ from: "", to: "" });
  const [errors, setErrors] = useState<{ from?: string; to?: string }>({});
  const openingCustom = useRef(false);
  const fieldId = useId();
  const fullRange = selected.from && selected.to
    ? `${displayDate(selected.from)} – ${displayDate(selected.to)}`
    : selected.from ? `Since ${displayDate(selected.from)}` : "All recorded dates";
  const compactRange = () => {
    if (period.period.preset !== "Custom") return period.period.preset;
    if (!selected.from || !selected.to) return "Custom";
    if (selected.from === selected.to) return shortDate(selected.from);
    if (selected.from.slice(0, 7) === selected.to.slice(0, 7))
      return `${Number(selected.from.slice(8))}–${shortDate(selected.to)}`;
    return `${shortDate(selected.from)}–${shortDate(selected.to)}`;
  };
  const openCustom = () => {
    const initial = period.period.preset === "Custom"
      ? { from: period.period.from ?? "", to: period.period.to ?? "" }
      : dashboardPresetRange("Custom", period.minimumDate, period.now);
    setDraft(initial);
    setErrors({});
    openingCustom.current = true;
    setCustomOpen(true);
  };
  const applyCustom = () => {
    const fromError = dateInputError(draft.from, undefined, period.now);
    const toError = dateInputError(draft.to, draft.from && !fromError ? draft.from : undefined, period.now);
    if (fromError || toError) {
      setErrors({ from: fromError ?? undefined, to: toError ?? undefined });
      return;
    }
    period.setPeriod({ preset: "Custom", ...draft });
    setCustomOpen(false);
  };
  return <div className="dashboard-standing-period">
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger className="dashboard-standing-filter-trigger" disabled={!period.ready}
        aria-label={`${label} date range: ${period.period.preset === "Custom" ? "Custom, " : `${period.period.preset}, `}${fullRange}`}>
        <CalendarDays size={16} aria-hidden="true" />
        <span>{compactRange()}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="dashboard-standing-range-menu" align="end" sideOffset={6} collisionPadding={8}
          aria-label={`${label} date range`}
          onCloseAutoFocus={(event) => { if (openingCustom.current) { event.preventDefault(); openingCustom.current = false; } }}>
          {(["All time", "7 days", "30 days", "Custom"] as const).map((preset) =>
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
    <Modal open={customOpen} onClose={() => setCustomOpen(false)} title="Custom date range"
      description={`Choose the dates for ${label}.`} className="reporting-date-sheet dashboard-standing-sheet dashboard-standing-custom-dialog">
      <div className="reporting-date-custom">
        <div className="reporting-date-field">
          <label htmlFor={`${fieldId}-from`}>From</label>
          <input id={`${fieldId}-from`} type="date" value={draft.from} max={period.now}
            aria-invalid={!!errors.from} aria-describedby={errors.from ? `${fieldId}-from-error` : undefined}
            onChange={(event) => { setDraft((current) => ({ ...current, from: event.target.value })); setErrors({}); }} />
          {errors.from && <span id={`${fieldId}-from-error`} className="date-field-error" role="alert">{errors.from}</span>}
        </div>
        <div className="reporting-date-field">
          <label htmlFor={`${fieldId}-to`}>To</label>
          <input id={`${fieldId}-to`} type="date" value={draft.to} max={period.now}
            aria-invalid={!!errors.to} aria-describedby={errors.to ? `${fieldId}-to-error` : undefined}
            onChange={(event) => { setDraft((current) => ({ ...current, to: event.target.value })); setErrors({}); }} />
          {errors.to && <span id={`${fieldId}-to-error`} className="date-field-error" role="alert">{errors.to}</span>}
        </div>
      </div>
      <div className="form-actions">
        <Button type="button" variant="secondary" onClick={() => setCustomOpen(false)}>Cancel</Button>
        <Button type="button" onClick={applyCustom}>Apply</Button>
      </div>
    </Modal>
  </div>;
}

const mobilePresets: ReportingPreset[] = ["Today", "7 days", "30 days", "All time", "Custom"];

function MobileReportingDateRange({ period, selected, presets, showAllTimeDates = false, compactTrigger = false }: {
  period: ReportingContextValue;
  selected: { from: string; to: string };
  presets?: ReportingPreset[];
  showAllTimeDates?: boolean;
  compactTrigger?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ReportingPeriod>(period.period);
  const [errors, setErrors] = useState<{ from?: string; to?: string }>({});
  const radioName = useId();
  const label = mobileReportingLabel(period.period, selected, showAllTimeDates);
  const dateLabel = label.startsWith(`${period.period.preset} · `)
    ? label.slice(period.period.preset.length + 3) : "";
  const openSheet = () => {
    const initial = period.period.preset === "Custom"
      ? period.period
      : { preset: period.period.preset, ...dashboardPresetRange("Custom", period.minimumDate, period.now) };
    setDraft(initial);
    setErrors({});
    setOpen(true);
  };
  const apply = () => {
    if (draft.preset === "Custom") {
      const from = draft.from ?? "";
      const to = draft.to ?? "";
      const fromError = dateInputError(from, undefined, period.now);
      const toError = dateInputError(to, from && !fromError ? from : undefined, period.now);
      if (fromError || toError) {
        setErrors({ from: fromError ?? undefined, to: toError ?? undefined });
        return;
      }
      period.setPeriod({ preset: "Custom", from, to });
    } else {
      period.setPeriod({ preset: draft.preset });
    }
    setOpen(false);
  };
  return <div className="mobile-reporting-period">
    <button type="button" className="mobile-reporting-trigger" aria-label={`Date range: ${label}`}
      disabled={!period.ready} onClick={openSheet}>
      <CalendarDays size={20} aria-hidden="true" />
      <span><strong>{period.period.preset}</strong>{!compactTrigger && dateLabel && <><span className="mobile-reporting-separator"> · </span>{dateLabel}</>}</span>
      <ChevronDown size={18} aria-hidden="true" />
    </button>
    <Modal open={open} onClose={() => setOpen(false)} title="Date range" description="Choose a reporting period." className={`reporting-date-sheet${presets ? " dashboard-standing-sheet" : ""}`}>
      <div className="reporting-date-presets" role="radiogroup" aria-label="Reporting period">
        {(presets ?? (period.allowSiteStart ? ["Since site start" as const, ...mobilePresets] : mobilePresets)).map((preset) => <label key={preset} className="reporting-date-option">
          <input type="radio" name={radioName} checked={draft.preset === preset}
            onChange={() => { setDraft((current) => ({ ...current, preset })); setErrors({}); }} />
          <span>{preset}</span>
          {draft.preset === preset && <Check size={18} aria-hidden="true" />}
        </label>)}
      </div>
      {draft.preset === "Custom" && <div className="reporting-date-custom">
        <div className="reporting-date-field">
          <label htmlFor={`${radioName}-from`}>From</label>
          <input id={`${radioName}-from`} type="date" value={draft.from ?? ""} max={period.now}
            aria-invalid={!!errors.from} aria-describedby={errors.from ? `${radioName}-from-error` : undefined}
            onChange={(event) => { setDraft((current) => ({ ...current, from: event.target.value })); setErrors((current) => ({ ...current, from: undefined, to: undefined })); }} />
          {errors.from && <span id={`${radioName}-from-error`} className="date-field-error" role="alert">{errors.from}</span>}
        </div>
        <div className="reporting-date-field">
          <label htmlFor={`${radioName}-to`}>To</label>
          <input id={`${radioName}-to`} type="date" value={draft.to ?? ""} max={period.now}
            aria-invalid={!!errors.to} aria-describedby={errors.to ? `${radioName}-to-error` : undefined}
            onChange={(event) => { setDraft((current) => ({ ...current, to: event.target.value })); setErrors((current) => ({ ...current, to: undefined })); }} />
          {errors.to && <span id={`${radioName}-to-error`} className="date-field-error" role="alert">{errors.to}</span>}
        </div>
      </div>}
      <Button type="button" className="reporting-date-apply" onClick={apply}>Apply</Button>
    </Modal>
  </div>;
}
