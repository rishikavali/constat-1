import type { ReactNode } from "react";

type EntryField = { id: string; node: ReactNode; required?: boolean };

/** Lays out the visible material fields while leaving hidden edit values in form state. */
export function MaterialEntrySections({ fields, type }: { fields: EntryField[]; type: string }) {
  const byId = new Map(fields.map((field) => [field.id, field]));
  const mainIds = ["material", "date", "type", "quantity"];
  const receiptIds = ["supplier", "reference"];
  const standardIds = new Set([...mainIds, ...receiptIds, "vehicle", "notes"]);
  const main = mainIds.map((id) => byId.get(id)).filter((field): field is EntryField => !!field);
  const receipt = type === "Received"
    ? receiptIds.map((id) => byId.get(id)).filter((field): field is EntryField => !!field)
    : [];
  const notes = byId.get("notes");
  const rest = fields.filter((field) => !standardIds.has(field.id) || (field.id === "vehicle" && field.required));

  return <>
    {main.map((field) => <div className={`material-entry-main-field material-entry-main-field--${field.id}`} key={field.id}>{field.node}</div>)}
    {receipt.length > 0 && <div className="material-entry-receipt-fields">
      {receipt.map((field) => <div key={field.id}>{field.node}</div>)}
    </div>}
    {notes && <div className="material-entry-notes-field">{notes.node}</div>}
    {rest.map((field) => <div className="material-entry-extra-field" key={field.id}>{field.node}</div>)}
  </>;
}
