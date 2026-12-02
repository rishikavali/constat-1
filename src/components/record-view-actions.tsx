"use client";

import { displayTimestamp } from "@/lib/format";
import type { TimedEntry } from "@/lib/entry-edit-window";
import { useEntryWindow } from "./entry-edit-window";
import { Button, Confirm } from "./ui";
import { useState } from "react";
import { toast } from "sonner";

type RecordAudit = TimedEntry & { updatedAt?: string };

export function RecordTimestamps({ record }: { record?: RecordAudit }) {
  const created = record?.entryCreatedAt || record?.createdAt;
  const updated = record?.updatedAt;
  if (!created && !updated) return null;
  return <div className="record-timestamps">
    {created && <span>Created {displayTimestamp(created)}</span>}
    {updated && Date.parse(updated) !== Date.parse(created ?? "") && <span>Last updated {displayTimestamp(updated)}</span>}
  </div>;
}

export function RecordViewActions({ record, onClose, onEdit, onDelete, deleteTitle, deleteDescription, children, busy = false }: {
  record?: RecordAudit;
  onClose: () => void;
  onEdit?: () => void;
  onDelete?: () => Promise<void>;
  deleteTitle?: string;
  deleteDescription?: string;
  children?: React.ReactNode;
  busy?: boolean;
}) {
  const entryWindow = useEntryWindow(record, !!record?.date && !!(onEdit || onDelete));
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    if (!onDelete || deleting) return;
    setDeleting(true);
    setError("");
    try {
      entryWindow.check();
      await onDelete();
      toast.success("Record deleted.");
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete the record. Try again.");
    } finally {
      setDeleting(false);
    }
  }

  return <>
    <RecordTimestamps record={record} />
    <div className="form-actions record-view-actions">
      {onDelete && !entryWindow.locked && <Button type="button" variant="secondary" className="record-view-delete"
        disabled={busy || deleting} onClick={() => { setError(""); setConfirming(true); }}>Delete record</Button>}
      {children}
      <Button type="button" variant="secondary" disabled={busy || deleting} onClick={onClose}>Close</Button>
      {onEdit && !entryWindow.locked && <Button type="button" disabled={busy || deleting} onClick={onEdit}>Edit record</Button>}
    </div>
    {entryWindow.locked && entryWindow.message && <p className="entry-window-notice">{entryWindow.message}</p>}
    <Confirm open={confirming} onClose={() => { if (!deleting) setConfirming(false); }}
      title={deleteTitle || "Delete record?"} description={deleteDescription || "This permanently removes the selected record."}
      confirmLabel="Delete record" busy={deleting} details={error && <p className="form-error" role="alert">{error}</p>}
      onConfirm={() => void remove()} />
  </>;
}
