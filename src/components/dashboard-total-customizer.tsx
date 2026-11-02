"use client";

import { useState } from "react";
import type { DashboardTotalOption } from "@/lib/dashboard-totals";
import { Button, Modal } from "./ui";

export function DashboardTotalCustomizer({
  options,
  selected,
  ready,
  saving,
  error,
  onSave,
  open,
  onClose,
}: {
  options: DashboardTotalOption[];
  selected: Set<string>;
  ready: boolean;
  saving: boolean;
  error: string;
  onSave: (ids: string[]) => Promise<boolean>;
  open: boolean;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Set<string>>(() => new Set(selected));
  const groups = new Map<string, DashboardTotalOption[]>();
  for (const option of options) groups.set(option.group, [...(groups.get(option.group) ?? []), option]);

  function toggle(id: string) {
    setDraft((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <Modal open={open} onClose={onClose} title="Dashboard totals"
      description="Choose the totals shown on your Dashboard. Your choices apply only to this site and your account."
      className="dashboard-totals-modal">
      <div className="dashboard-totals-list">
        {[...groups].map(([group, rows]) => (
          <fieldset key={group} className="dashboard-totals-group">
            <legend>{group}</legend>
            {rows.map((option) => (
              <label key={option.id} className="dashboard-total-choice">
                <input type="checkbox" checked={draft.has(option.id)} onChange={() => toggle(option.id)} />
                <span>{option.label}{option.unit && !option.label.toLocaleLowerCase().endsWith(option.unit.toLocaleLowerCase()) && <small>{option.unit}</small>}</span>
              </label>
            ))}
          </fieldset>
        ))}
      </div>
      {error && <p className="error-message" role="alert">{error}</p>}
      <div className="form-actions dashboard-totals-actions">
        <Button type="button" variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button type="button" disabled={!ready || saving} onClick={async () => {
          const ids = options.filter((option) => draft.has(option.id)).map((option) => option.id);
          if (await onSave(ids)) onClose();
        }}>{saving ? "Saving…" : "Save"}</Button>
      </div>
    </Modal>
  );
}

// A fresh editor instance is mounted on each open, so Cancel discards its draft.
export function DashboardTotalDialog(props: Parameters<typeof DashboardTotalCustomizer>[0]) {
  return props.open ? <DashboardTotalCustomizer {...props} /> : null;
}
