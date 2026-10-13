"use client";
import { useEffect, useId, useRef, useState, type Ref } from "react";
import { CalendarDays } from "lucide-react";
import {
  boundedDashboardRange,
  dashboardPresetRange,
  dateInputError,
  readableDateValue,
} from "@/lib/dashboard-date-range";
import { displayDate, today, shiftDay } from "@/lib/format";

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
}) {
  const [custom, setCustom] = useState(false);
  const [chosenPreset, setChosenPreset] = useState<string | null>(null);
  const customInitialized = useRef(false);
  const now = currentDay ?? today();
  const change = (a: string, b: string) => {
    if (disabled) return;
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
  const selected = disabled
    ? "Today"
    : custom
      ? "Custom"
      : chosenMatches
        ? chosenPreset
        : preset;
  const isCustom = selected === "Custom";
  const presetSelect = useRef<HTMLSelectElement>(null);
  const customSelect = useRef<HTMLSelectElement>(null);
  const moveFocus = useRef(false);
  useEffect(() => {
    if (summary && moveFocus.current) {
      (isCustom ? customSelect : presetSelect).current?.focus({
        preventScroll: true,
      });
      moveFocus.current = false;
    }
  }, [summary, isCustom]);
  const selector = (ref?: Ref<HTMLSelectElement>) => (
    <select
      ref={ref}
      aria-label="Date range"
      disabled={disabled}
      value={selected}
      onChange={(e) => {
        if (disabled) return;
        const v = e.target.value;
        moveFocus.current = summary && (v === "Custom") !== isCustom;
        setCustom(v === "Custom");
        setChosenPreset(v);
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
        "Today",
        "7 days",
        "30 days",
        ...(!compact ? ["All time"] : []),
        "Custom",
      ].map((v) => (
        <option key={v}>{v}</option>
      ))}
    </select>
  );
  if (summary)
    return (
      <div
        className={`date-filter dashboard-date-filter${isCustom ? " is-custom" : ""}`}
      >
        <div
          className={`date-filter-presentation date-preset-controls${!isCustom ? " is-active" : ""}`}
          aria-hidden={isCustom}
          inert={isCustom}
        >
          {selector(presetSelect)}
          <span className="date-period-summary" aria-live="polite">
            {selected === "All time" ? (
              "All recorded dates"
            ) : from === to ? (
              <time dateTime={from}>{displayDate(from)}</time>
            ) : (
              <>
                <time dateTime={from}>{displayDate(from)}</time> –{" "}
                <time dateTime={to}>{displayDate(to)}</time>
              </>
            )}
          </span>
        </div>
        <div
          className={`date-filter-presentation date-custom-controls${isCustom ? " is-active" : ""}`}
          aria-hidden={!isCustom}
          inert={!isCustom}
        >
          {selector(customSelect)}
          <ReadableDateInput
            key={`${selected}:from`}
            label="From"
            value={from}
            min={minimumDate || undefined}
            max={bounded ? (to && to < now ? to : now) : to || undefined}
            disabled={disabled}
            onChange={(day) => {
              setCustom(true);
              change(day, to);
            }}
          />
          <ReadableDateInput
            key={`${selected}:to`}
            label="To"
            value={to}
            min={from || undefined}
            max={bounded ? now : undefined}
            disabled={disabled}
            onChange={(day) => {
              setCustom(true);
              change(from, day);
            }}
          />
        </div>
      </div>
    );
  return (
    <div className="date-filter">
      {selector()}
      <label className="date-input-label">
        From
        <input
          aria-label="From date"
          type="date"
          value={from}
          min={minimumDate || undefined}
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
