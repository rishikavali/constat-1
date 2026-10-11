"use client";
import { useEffect, useId, useRef, useState, type Ref } from "react";
import { CalendarDays } from "lucide-react";
import { displayDate, today, shiftDay } from "@/lib/format";

function readableDateValue(text: string) {
  const match = text.trim().match(/^(\d{1,2})\s+([a-z]{3,4})\s+(\d{4})$/i);
  if (!match) return null;
  const month = "jan feb mar apr may jun jul aug sep oct nov dec"
    .split(" ")
    .indexOf(match[2].toLowerCase().replace(/^sept$/, "sep"));
  if (month < 0) return null;
  const day = `${match[3]}-${String(month + 1).padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  const date = new Date(`${day}T12:00:00`);
  return date.getFullYear() === Number(match[3]) &&
    date.getMonth() === month &&
    date.getDate() === Number(match[1])
    ? day
    : null;
}

function ReadableDateInput({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: string;
  min?: string;
  max?: string;
  onChange: (day: string) => void;
}) {
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState({
    value,
    text: value ? displayDate(value) : "",
  });
  const [touched, setTouched] = useState(false);
  const text =
    draft.value === value ? draft.text : value ? displayDate(value) : "";
  const invalid = touched && !!text && !readableDateValue(text);
  return (
    <div className="date-readable-field">
      <div className="date-readable-control">
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          aria-label={`${label} date`}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-error` : undefined}
          type="text"
          placeholder="11 Oct 2026"
          value={text}
          onChange={(e) => {
            const nextText = e.target.value;
            const day = nextText ? readableDateValue(nextText) : "";
            setDraft({ value: day ?? value, text: nextText });
            setTouched(false);
            if (day !== null) onChange(day);
          }}
          onBlur={() => {
            setTouched(true);
            if (readableDateValue(text))
              setDraft({ value, text: displayDate(value) });
          }}
        />
        <button
          className="icon-button"
          type="button"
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
          value={value}
          min={min}
          max={max}
          onChange={(e) => {
            const day = e.target.value;
            setDraft({ value: day, text: day ? displayDate(day) : "" });
            setTouched(false);
            onChange(day);
          }}
        />
      </div>
      {invalid && (
        <span id={`${id}-error`} className="date-field-error" role="alert">
          Use a date like 11 Oct 2026.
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
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  compact?: boolean;
  summary?: boolean;
}) {
  const [custom, setCustom] = useState(false);
  const now = today();
  const preset =
    to === now && from === now
      ? "Today"
      : to === now && from === shiftDay(now, -6)
        ? "7 days"
        : to === now && from === shiftDay(now, -29)
          ? "30 days"
          : !from && !to
            ? "All time"
            : "Custom";
  const selected = custom ? "Custom" : preset;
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
      value={selected}
      onChange={(e) => {
        const v = e.target.value;
        moveFocus.current = summary && (v === "Custom") !== isCustom;
        setCustom(v === "Custom");
        onChange(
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
            max={to || undefined}
            onChange={(day) => {
              setCustom(true);
              onChange(day, to);
            }}
          />
          <ReadableDateInput
            key={`${selected}:to`}
            label="To"
            value={to}
            min={from || undefined}
            onChange={(day) => {
              setCustom(true);
              onChange(from, day);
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
          max={to || undefined}
          onChange={(e) => {
            setCustom(true);
            onChange(e.target.value, to);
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
          onChange={(e) => {
            setCustom(true);
            onChange(from, e.target.value);
          }}
        />
      </label>
    </div>
  );
}
