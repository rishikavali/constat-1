import type { ReactNode } from "react";

type EntryField = { id: string; node: ReactNode; required?: boolean };

/** Keeps the receipt workflow compact without unmounting historical edit values. */
export function MaterialEntrySections({ fields, type }: { fields: EntryField[]; type: string }) {
  const byId = new Map(fields.map((field) => [field.id, field]));
  const mainIds = ["material", "date", "type", "quantity"];
  const receiptIds = ["supplier", "reference"];
  const disclosureIds = new Set([...receiptIds, "vehicle", "notes"]);
  const main = mainIds.map((id) => byId.get(id)).filter((field): field is EntryField => !!field);
  const receipt = type === "Received"
    ? receiptIds.map((id) => byId.get(id)).filter((field): field is EntryField => !!field && !field.required)
    : [];
  const notes = byId.get("notes");
  const rest = fields.filter((field) => !mainIds.includes(field.id) &&
    (!disclosureIds.has(field.id) || field.required));

  return <>
    {main.map((field) => <div className="material-entry-main-field" key={field.id}>{field.node}</div>)}
    {rest.map((field) => <div className="material-entry-extra-field" key={field.id}>{field.node}</div>)}
    {receipt.length > 0 && <details className="material-entry-disclosure">
      <summary>Add receipt details</summary>
      <div className="material-entry-disclosure-fields">
        {receipt.map((field) => <div key={field.id}>{field.node}</div>)}
      </div>
    </details>}
    {notes && !notes.required && <details className="material-entry-disclosure">
      <summary>Add note</summary>
      <div className="material-entry-disclosure-fields">{notes.node}</div>
    </details>}
  </>;
}
