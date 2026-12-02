"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import { dateInputError, isCalendarDay, readableDateValue } from "@/lib/dashboard-date-range";
import { displayDate } from "@/lib/format";

export function readDay(text: string) {
  const trimmed = text.trim();
  return isCalendarDay(trimmed) ? trimmed : readableDateValue(trimmed);
}

type FieldAccessibility = Pick<React.AriaAttributes, "aria-invalid" | "aria-describedby" | "aria-labelledby">;
type Bounds = { min?: string; max?: string; required?: boolean; readOnly?: boolean; disabled?: boolean };

export function ReadableDateInput({ id, label, calendarLabel, text, min, max, required, readOnly, disabled, error, validate = false, onChange, onBlur, ...accessibility }: Bounds & FieldAccessibility & {
  id?: string; label?: string; calendarLabel?: string; text: string; error?: string; validate?: boolean;
  onChange: (text: string) => void; onBlur?: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const day = readDay(text);
  const errorFor = (value: string) => value.trim() ? dateInputError(readDay(value), min, max) : null;
  const validity = validate ? errorFor(text) : null;
  useEffect(() => { ref.current?.setCustomValidity(validity ?? ""); }, [validity]);

  return <span className="reporting-date-input" data-calendar={!readOnly || undefined}>
    <input ref={ref} id={id} aria-label={label} type="text" value={text} placeholder="DD Mon YYYY"
      autoComplete="off" data-unparsed-date={validate && !!text.trim() && !day || undefined} required={required} readOnly={readOnly} disabled={disabled}
      aria-invalid={!!error || undefined} aria-describedby={id && error ? `${id}-error` : undefined}
      {...accessibility}
      onChange={event => {
        if (validate) event.currentTarget.setCustomValidity(errorFor(event.target.value) ?? "");
        onChange(event.target.value);
      }}
      onBlur={() => {
        if (onBlur) onBlur();
        else if (day && text !== displayDate(day)) onChange(displayDate(day));
      }} />
    {!readOnly && <span className="reporting-date-calendar">
      <CalendarDays size={17} aria-hidden="true" />
      <input type="date" aria-label={calendarLabel ?? (label ? `Choose ${label.toLowerCase()}` : "Choose date")}
        value={day ?? ""} min={min} max={max} disabled={disabled}
        onChange={event => onChange(event.target.value ? displayDate(event.target.value) : "")} />
    </span>}
  </span>;
}

/** Visible text is formatted for humans. Parent forms keep the date-only ISO value. */
export function DateInput({ value, onChange, label = "Date", ...props }: Bounds & FieldAccessibility & {
  value: string; onChange: (day: string) => void; label?: string; error?: string;
}) {
  const [draft, setDraft] = useState<{ from: string; day: string; text: string } | null>(null);
  const formatted = value && isCalendarDay(value) ? displayDate(value) : "";
  const text = draft && (value === draft.from || value === draft.day) ? draft.text : formatted;
  return <ReadableDateInput {...props} label={label} text={text} validate
    onChange={next => {
      const day = readDay(next) ?? "";
      setDraft({ from: value, day, text: next });
      if (day !== value) onChange(day);
    }}
    onBlur={() => { if (readDay(text)) setDraft(null); }} />;
}
