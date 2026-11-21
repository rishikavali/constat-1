"use client";

import { useId, useState } from "react";
import { CalendarDays } from "lucide-react";
import { dateInputError, isCalendarDay, readableDateValue } from "@/lib/dashboard-date-range";
import { displayDate } from "@/lib/format";
import { Button, Modal } from "./ui";

type Range = { from: string; to: string };

function readDay(text: string) {
  const trimmed = text.trim();
  return isCalendarDay(trimmed) ? trimmed : readableDateValue(trimmed);
}

function ReportingDateInput({ label, text, max, error, onChange }: {
  label: string; text: string; max: string; error?: string; onChange: (text: string) => void;
}) {
  const id = useId();
  const day = readDay(text);
  return <div className="reporting-date-field">
    <label htmlFor={id}>{label}</label>
    <div className="reporting-date-input">
      <input id={id} type="text" value={text} placeholder="16 Oct 2026"
        aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined}
        onChange={event => onChange(event.target.value)}
        onBlur={() => { if (day && text !== displayDate(day)) onChange(displayDate(day)); }} />
      <label className="reporting-date-calendar">
        <CalendarDays size={17} aria-hidden="true" />
        <input type="date" aria-label={`Choose ${label.toLowerCase()} date`} value={day ?? ""} max={max}
          onChange={event => onChange(event.target.value ? displayDate(event.target.value) : "")} />
      </label>
    </div>
    {error && <span className="date-field-error" id={`${id}-error`} role="alert">{error}</span>}
  </div>;
}

export function CustomReportingRangeDialog({ initial, max, onClose, onApply }: {
  initial: Range; max: string; onClose: () => void; onApply: (range: Range) => void;
}) {
  const [draft, setDraft] = useState(() => ({ from: displayDate(initial.from), to: displayDate(initial.to) }));
  const [errors, setErrors] = useState<Partial<Range>>({});
  const change = (key: keyof Range, text: string) => {
    setDraft(current => ({ ...current, [key]: text }));
    setErrors({});
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const from = readDay(draft.from);
    const to = readDay(draft.to);
    const startError = dateInputError(from, undefined, max);
    const endError = dateInputError(to, undefined, max)
      ?? (from && to && from > to ? "End date must be on or after the start date." : null);
    if (startError || endError || !from || !to) {
      setErrors({ from: startError ?? undefined, to: endError ?? undefined });
      return;
    }
    onApply({ from, to });
  };

  return <Modal open onClose={onClose} title="Custom date range" description="Choose a start and end date."
    className="reporting-date-sheet dashboard-standing-sheet dashboard-standing-custom-dialog">
    <form onSubmit={submit}>
      <div className="reporting-date-custom">
        <ReportingDateInput label="From" text={draft.from} max={max} error={errors.from} onChange={text => change("from", text)} />
        <ReportingDateInput label="To" text={draft.to} max={max} error={errors.to} onChange={text => change("to", text)} />
      </div>
      <div className="form-actions">
        <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit">Apply</Button>
      </div>
    </form>
  </Modal>;
}
