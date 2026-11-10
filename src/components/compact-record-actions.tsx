"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Archive, MoreHorizontal, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { useEntryWindow } from "./entry-edit-window";
import type { TimedEntry } from "@/lib/entry-edit-window";

export function CompactRecordActions({
  name,
  record,
  onView,
  onEdit,
  onDelete,
  onArchive,
  onRestore,
  hideView = false,
}: {
  name: string;
  record?: TimedEntry;
  onView: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onArchive?: () => void;
  onRestore?: () => void;
  hideView?: boolean;
}) {
  const entryWindow = useEntryWindow(record, !!record && "date" in record);
  return <div className="compact-record-actions">
    {!hideView && <button type="button" className="btn btn-secondary compact-record-view" onClick={onView} aria-label={`View ${name}`}>View</button>}
    {(onEdit || onDelete || onArchive || onRestore) && <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger className="compact-record-more" aria-label={`Actions for ${name}`} title={`Actions for ${name}`}>
        <MoreHorizontal size={18} aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="compact-record-menu" align="end" sideOffset={5} collisionPadding={8}>
          {onEdit && <DropdownMenu.Item disabled={entryWindow.locked} onSelect={onEdit}><Pencil size={15} aria-hidden="true" />Edit</DropdownMenu.Item>}
          {onDelete && <DropdownMenu.Item disabled={entryWindow.locked} className="compact-record-delete" onSelect={onDelete}><Trash2 size={15} aria-hidden="true" />Delete</DropdownMenu.Item>}
          {onArchive && <DropdownMenu.Item disabled={entryWindow.locked} onSelect={onArchive}><Archive size={15} aria-hidden="true" />Archive</DropdownMenu.Item>}
          {onRestore && <DropdownMenu.Item disabled={entryWindow.locked} onSelect={onRestore}><RotateCcw size={15} aria-hidden="true" />Restore</DropdownMenu.Item>}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>}
    {entryWindow.message && <small className="entry-window-notice">{entryWindow.message}</small>}
  </div>;
}
