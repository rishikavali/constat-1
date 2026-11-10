"use client";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { CalendarDays } from "lucide-react";
import {
  boundedDashboardRange,
  dashboardPresetRange,
  dateInputError,
  readableDateValue,
} from "@/lib/dashboard-date-range";
import { displayDate, today, shiftDay } from "@/lib/format";
import type { ReportingPeriod, ReportingPreset } from "@/lib/reporting-period";

function ReadableDateInput({
  label,
  value,
  min,
  max,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  min?: string;
  max?: string;
  onChange: (day: string) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const context = `${value}:${min ?? ""}:${max ?? ""}:${disabled}`;
  const canonical = value ? displayDate(value) : "";
  const [draft, setDraft] = useState({
    context,
    text: canonical,
    editing: false,
    error: null as string | null,
  });
  const view =
    draft.context === context
      ? draft
      : { context, text: canonical, editing: false, error: null };
  const commit = (text: string) => {
    if (disabled) return;
    const day = readableDateValue(text);
    const error = dateInputError(day, min, max);
    if (error) {
      setDraft({ context, text: canonical, editing: false, error });
      return;
    }
    setDraft({ context, text: displayDate(day!), editing: false, error: null });
    if (day !== value) onChange(day!);
  };
  const commitPicker = (event: React.FormEvent<HTMLInputElement>) => {
    const day = event.currentTarget.value;
    const error = dateInputError(day, min, max);
    if (disabled || error) {
      event.currentTarget.value = value;
      setDraft({ context, text: canonical, editing: false, error });
      return;
    }
    setDraft({ context, text: displayDate(day), editing: false, error: null });
    if (day !== value) onChange(day);
  };
  return (
    <div className="date-readable-field">
      <div className="date-readable-control">
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          aria-label={`${label} date`}
          type="text"
          placeholder="11 Oct 2026"
          disabled={disabled}
          value={view.text}
          aria-invalid={(view.editing && !!view.error) || undefined}
          aria-describedby={
            [view.error ? `${id}-error` : "", min || max ? `${id}-bounds` : ""]
              .filter(Boolean)
              .join(" ") || undefined
          }
          onFocus={() =>
            setDraft({ context, text: view.text, editing: true, error: null })
          }
          onChange={(event) => {
            const text = event.target.value,
              day = readableDateValue(text);
            // Drafts never reach dashboard calculations, including valid-looking partial edits.
            setDraft({
              context,
              text,
              editing: true,
              error: day ? dateInputError(day, min, max) : null,
            });
          }}
          onBlur={() => commit(view.text)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit(view.text);
            }
            if (event.key === "Escape") {
              event.preventDefault();
              setDraft({
                context,
                text: canonical,
                editing: false,
                error: null,
              });
            }
          }}
        />
        <button
          className="icon-button"
          type="button"
          disabled={disabled}
          aria-label={`Choose ${label.toLowerCase()} date`}
          onClick={() => picker.current?.showPicker()}
        >
          <CalendarDays size={16} aria-hidden="true" />
        </button>
        <input
          ref={picker}
          className="date-picker-input"
          type="date"
          aria-hidden="true"
          tabIndex={-1}
          disabled={disabled}
          value={value}
          min={min}
          max={max}
          onInput={commitPicker}
          onChange={commitPicker}
        />
      </div>
      {(min || max) && (
        <span id={`${id}-bounds`} hidden>
          {min ? `Earliest available date: ${displayDate(min)}. ` : ""}
          {max ? `Latest available date: ${displayDate(max)}.` : ""}
        </span>
      )}
      {view.error && (
        <span id={`${id}-error`} className="date-field-error" role="alert">
          {view.error}
        </span>
      )}
    </div>
  );
}
export function DateRange({
  from,
  to,
  onChange,
  compact = false,
  summary = false,
  minimumDate = null,
  currentDay,
  bounded = false,
  disabled = false,
  loading = false,
  reportingPeriod,
  includeSiteStart = false,
  onReportingPeriodChange,
  className = "",
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  compact?: boolean;
  summary?: boolean;
  minimumDate?: string | null;
  currentDay?: string;
  bounded?: boolean;
  disabled?: boolean;
  loading?: boolean;
  reportingPeriod?: ReportingPeriod;
  includeSiteStart?: boolean;
  onReportingPeriodChange?: (period: ReportingPeriod) => void;
  className?: string;
}) {
  const [custom, setCustom] = useState(false);
  const [chosenPreset, setChosenPreset] = useState<string | null>(null);
  const [lastCustom, setLastCustom] = useState({ from, to });
  const [lastPreset, setLastPreset] = useState({ from, to, allTime: false });
  const summaryMeasure = useRef<HTMLSpanElement>(null);
  const [summaryWidth, setSummaryWidth] = useState<number | null>(null);
  useEffect(() => {
    const measure = summaryMeasure.current;
    if (!summary || !measure) return;
    // Measure only the label, independent of the hidden Custom fields or a
    // narrow mobile container. Font, date and loading-indicator changes resize it.
    const observer = new ResizeObserver(([entry]) => {
      setSummaryWidth(Math.ceil(entry.contentRect.width));
    });
    observer.observe(measure);
    return () => observer.disconnect();
  }, [summary]);
  const customInitialized = useRef(false);
  const now = currentDay ?? today();
  const change = (a: string, b: string) => {
    if (disabled) return;
    if (onReportingPeriodChange) {
      const next = bounded ? boundedDashboardRange(a, b, null, now) : { from: a, to: b };
      onReportingPeriodChange({ preset: "Custom", ...next });
      return;
    }
    if (!bounded) return onChange(a, b);
    const next = boundedDashboardRange(a, b, minimumDate, now);
    onChange(next.from, next.to);
  };
  const weekFrom = bounded
    ? dashboardPresetRange("7 days", minimumDate, now).from
    : shiftDay(now, -6);
  const monthFrom = bounded
    ? dashboardPresetRange("30 days", minimumDate, now).from
    : shiftDay(now, -29);
  const preset =
    to === now && from === now
      ? "Today"
      : to === now && from === weekFrom
        ? "7 days"
        : to === now && from === monthFrom
          ? "30 days"
          : !from && !to
            ? "All time"
            : "Custom";
  const chosenMatches =
    bounded &&
    chosenPreset &&
    to === now &&
    from === dashboardPresetRange(chosenPreset, minimumDate, now).from;
  const selected = reportingPeriod?.preset ?? (disabled
    ? "Today"
    : custom
      ? "Custom"
      : chosenMatches
        ? chosenPreset
        : preset);
  const isCustom = selected === "Custom";
  const customFrom = isCustom ? from : lastCustom.from;
  const customTo = isCustom ? to : lastCustom.to;
  const summaryFrom = isCustom ? lastPreset.from : from;
  const summaryTo = isCustom ? lastPreset.to : to;
  const allTimeSummary = isCustom
    ? lastPreset.allTime
    : selected === "All time";
  const summaryLabel = allTimeSummary ? (
    "All recorded dates"
  ) : summaryFrom === summaryTo ? (
    <time dateTime={summaryFrom}>{displayDate(summaryFrom)}</time>
  ) : (
    <>
      <time dateTime={summaryFrom}>{displayDate(summaryFrom)}</time> –{" "}
      <time dateTime={summaryTo}>{displayDate(summaryTo)}</time>
    </>
  );
  const selector = () => (
    <select
      aria-label="Date range"
      disabled={disabled}
      value={selected}
      onChange={(e) => {
        if (disabled) return;
        const v = e.target.value;
        // Both presentations stay mounted while they crossfade. Preserve the
        // outgoing values, and keep focus on this one persistent selector.
        if (summary && isCustom && v !== "Custom") setLastCustom({ from, to });
        if (summary && !isCustom && v === "Custom")
          setLastPreset({ from, to, allTime: selected === "All time" });
        setCustom(v === "Custom");
        setChosenPreset(v);
        if (onReportingPeriodChange) {
          if (v === "Custom") {
            const next = customInitialized.current
              ? boundedDashboardRange(from, to || now, minimumDate, now)
              : dashboardPresetRange("Custom", minimumDate, now);
            customInitialized.current = true;
            onReportingPeriodChange({ preset: "Custom", ...next });
          } else {
            onReportingPeriodChange({ preset: v as ReportingPreset });
          }
          return;
        }
        if (bounded && v !== "All time") {
          const next =
            v === "Custom" && customInitialized.current
              ? boundedDashboardRange(from, to, minimumDate, now)
              : dashboardPresetRange(v, minimumDate, now);
          if (v === "Custom") customInitialized.current = true;
          change(next.from, next.to);
          return;
        }
        change(
          v === "Today"
            ? now
            : v === "7 days"
              ? shiftDay(now, -6)
              : v === "30 days"
                ? shiftDay(now, -29)
                : v === "All time"
                  ? ""
                  : from || now,
          v === "All time" ? "" : now,
        );
      }}
    >
      {[
        ...(includeSiteStart ? ["Since site start"] : []),
        "Today",
        "7 days",
        "30 days",
        ...(!compact || reportingPeriod ? ["All time"] : []),
        "Custom",
      ].map((v) => (
        <option key={v}>{v}</option>
      ))}
    </select>
  );
  if (summary)
    return (
      <div
        className={`date-filter dashboard-date-filter${isCustom ? " is-custom" : ""}${summaryFrom === summaryTo ? " is-single-day" : ""} ${className}`}
        style={
          summaryWidth === null
            ? undefined
            : ({ "--date-summary-width": `${summaryWidth}px` } as CSSProperties)
        }
      >
        {selector()}
        <div className="date-filter-details">
          <div
            className={`date-filter-presentation date-preset-controls${!isCustom ? " is-active" : ""}`}
            aria-hidden={isCustom}
            inert={isCustom}
          >
            <span className="date-period-summary" aria-live="polite">
              {summaryLabel}
              {loading && (
                <span
                  className="date-loading-indicator"
                  role="status"
                  title="Loading date options. Today is available."
                >
                  <span className="visually-hidden">
                    Loading date options. Today is available.
                  </span>
                </span>
              )}
            </span>
          </div>
          <span
            ref={summaryMeasure}
            className="date-summary-measure"
            aria-hidden="true"
          >
            {summaryLabel}
            {loading && <span className="date-summary-loading-space" />}
          </span>
          <div
            className={`date-filter-presentation date-custom-controls${isCustom ? " is-active" : ""}`}
            aria-hidden={!isCustom}
            inert={!isCustom}
          >
            <ReadableDateInput
              label="From"
              value={customFrom}
              min={reportingPeriod ? undefined : minimumDate || undefined}
              max={
                bounded
                  ? customTo && customTo < now
                    ? customTo
                    : now
                  : customTo || undefined
              }
              disabled={disabled || !isCustom}
              onChange={(day) => {
                setCustom(true);
                change(day, to);
              }}
            />
            <ReadableDateInput
              label="To"
              value={customTo}
              min={customFrom || undefined}
              max={bounded ? now : undefined}
              disabled={disabled || !isCustom}
              onChange={(day) => {
                setCustom(true);
                change(from, day);
              }}
            />
          </div>
        </div>
      </div>
    );
  return (
    <div className={`date-filter ${className}`}>
      {selector()}
      <label className="date-input-label">
        From
        <input
          aria-label="From date"
          type="date"
          value={from}
          min={reportingPeriod ? undefined : minimumDate || undefined}
          max={bounded ? (to && to < now ? to : now) : to || undefined}
          disabled={disabled}
          onChange={(e) => {
            setCustom(true);
            change(e.target.value, to);
          }}
        />
      </label>
      <span className="date-separator">—</span>
      <label className="date-input-label">
        To
        <input
          aria-label="To date"
          type="date"
          value={to}
          min={from || undefined}
          max={bounded ? now : undefined}
          disabled={disabled}
          onChange={(e) => {
            setCustom(true);
            change(from, e.target.value);
          }}
        />
      </label>
    </div>
  );
}
