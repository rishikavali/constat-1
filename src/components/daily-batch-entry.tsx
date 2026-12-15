"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { isCalendarDay } from "@/lib/dashboard-date-range";
import { businessDay } from "@/lib/entry-edit-window";
import { newId } from "@/lib/id";
import { DateInput } from "./date-input";
import { useEntryWindow } from "./entry-edit-window";
import { Button, Confirm, Field, Modal } from "./ui";

export type BatchEntryRow = {
  id: string;
  label: string;
  description?: string;
  existing?: string;
  readOnly?: boolean;
};

export function DailyBatchEntry<Row extends BatchEntryRow, Draft>({ title, initialDate, candidates, empty, unavailable,
  selected, renderFields, prepare, onClose, preparing = false }: {
  title: string;
  initialDate?: string;
  candidates: (date: string) => Row[];
  empty: string;
  unavailable?: ReactNode;
  selected: (draft: Draft) => boolean;
  renderFields: (row: Row, draft: Draft | undefined, change: (draft: Draft) => void) => ReactNode;
  prepare: (row: Row, draft: Draft, date: string, id: string) => () => Promise<void>;
  onClose: () => void;
  preparing?: boolean;
}) {
  const [date, setDate] = useState(initialDate ?? businessDay());
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [discard, setDiscard] = useState<{ newDate?: string } | null>(null);
  const ids = useRef(new Map<string, string>());
  const submitting = useRef(false);
  const entryWindow = useEntryWindow();
  const rows = candidates(date);
  const selectedRows = rows.filter(row => !saved.includes(row.id) && drafts[row.id] !== undefined && selected(drafts[row.id]));
  const closeOrConfirm = () => {
    if (submitting.current || preparing) return false;
    if (selectedRows.length) { setDiscard({}); return false; }
    return true;
  };
  const changeDate = (next: string) => {
    if (next === date) return;
    if (selectedRows.length) { setDiscard({ newDate: next }); return; }
    reset(next);
  };
  function reset(next: string) {
    setDate(next);
    setDrafts({});
    setErrors({});
    setSaved([]);
    setMessage("");
    ids.current.clear();
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!selectedRows.length || submitting.current || unavailable || preparing) return;
    setMessage("");
    const invalid: Record<string, string> = {};
    const jobs: { row: Row; save: () => Promise<void> }[] = [];
    try {
      if (!isCalendarDay(date)) throw new Error("Choose a valid date.");
      entryWindow.check(date);
      for (const row of selectedRows) {
        try {
          if (row.readOnly) throw new Error("This row already has a saved record. Open it from the register to make changes.");
          const id = ids.current.get(row.id) ?? newId();
          ids.current.set(row.id, id);
          jobs.push({ row, save: prepare(row, drafts[row.id], date, id) });
        } catch (cause) {
          invalid[row.id] = cause instanceof Error ? cause.message : "Check this row.";
        }
      }
      setErrors(invalid);
      if (Object.keys(invalid).length) { setMessage("Fix the highlighted rows before saving."); return; }
      submitting.current = true;
      setBusy(true);
      const completed: string[] = [];
      for (const job of jobs) {
        try {
          await job.save();
          completed.push(job.row.id);
        } catch (cause) {
          setSaved(previous => [...previous, ...completed]);
          setErrors({ [job.row.id]: cause instanceof Error ? cause.message : "Could not save this row." });
          setMessage(`${saved.length + completed.length} saved. Review the error and retry the remaining rows.`);
          return;
        }
      }
      toast.success(`${saved.length + completed.length} records saved.`);
      onClose();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Could not save the records.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <>
    <Modal open title={title} description={null} className="daily-batch-modal" onClose={onClose} onBeforeClose={closeOrConfirm}>
      <form className="record-form" noValidate onSubmit={submit}>
        <fieldset className="daily-batch-date-fields" disabled={busy || preparing}>
          <Field className="daily-batch-date" label="Date" required><DateInput value={date} required {...entryWindow.dateProps} onChange={changeDate} /></Field>
        </fieldset>
        <div className="daily-batch-scroll" role="region" aria-label="Batch records" tabIndex={0}>
          <fieldset className="daily-batch-fields" disabled={busy || preparing}>
          {unavailable ?? (rows.length ? <div className="daily-batch-list">
            {rows.map(row => <div key={row.id} className="daily-batch-row">
              <div><strong>{row.label}</strong>{row.description && <p className="hint">{row.description}</p>}
                {row.existing && <p className="hint">{row.existing}</p>}</div>
              {saved.includes(row.id) ? <p className="hint">Saved in this batch</p> : !row.readOnly &&
                renderFields(row, drafts[row.id], draft => {
                  setDrafts(previous => ({ ...previous, [row.id]: draft }));
                  setErrors(previous => ({ ...previous, [row.id]: "" }));
                  setMessage("");
                })}
              {errors[row.id] && <p className="field-error" role="alert">{errors[row.id]}</p>}
            </div>)}
          </div> : <p className="hint">{empty}</p>)}
          </fieldset>
        </div>
        {message && <p className="form-error" role="alert">{message}</p>}
        <div className="form-actions">
          <Button variant="secondary" disabled={busy || preparing} type="button" onClick={() => { if (closeOrConfirm()) onClose(); }}>Cancel</Button>
          <Button type="submit" disabled={busy || preparing || !!unavailable || !selectedRows.length || entryWindow.isDateLocked(date)}>
            {busy ? "Saving…" : `Save ${selectedRows.length || ""} ${selectedRows.length === 1 ? "record" : "records"}`.replace("  ", " ")}
          </Button>
        </div>
      </form>
    </Modal>
    {discard && <Confirm open title="Discard unsaved rows?" description="Any rows already saved will remain in the register."
      confirmLabel="Discard changes" onClose={() => setDiscard(null)} onConfirm={() => {
        const next = discard.newDate;
        setDiscard(null);
        if (next) reset(next);
        else onClose();
      }} />}
  </>;
}
