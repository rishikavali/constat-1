import type { ReactNode } from "react";

type EntryField = { id: string; node: ReactNode; required?: boolean };

/** Keeps the receipt workflow compact without unmounting historical edit values. */
export function MaterialEntrySections({ fields, type, savedValues = {} }: { fields: EntryField[]; type: string; savedValues?: Record<string, unknown> }) {
  const byId = new Map(fields.map((field) => [field.id, field]));
  const mainIds = ["material", "date", "type", "quantity"];
  const receiptIds = ["supplier", "reference"];
  const disclosureIds = new Set([...receiptIds, "vehicle", "notes"]);
  const main = mainIds.map((id) => byId.get(id)).filter((field): field is EntryField => !!field);
  const receipt = type === "Received"
    ? receiptIds.map((id) => byId.get(id)).filter((field): field is EntryField => !!field)
    : [];
  const notes = byId.get("notes");
  const rest = fields.filter((field) => !mainIds.includes(field.id) &&
    (!disclosureIds.has(field.id) || (field.required && !receiptIds.includes(field.id))));

  return <>
    {main.map((field) => <div className={`material-entry-main-field material-entry-main-field--${field.id}`} key={field.id}>{field.node}</div>)}
    {rest.map((field) => <div className="material-entry-extra-field" key={field.id}>{field.node}</div>)}
    {receipt.length > 0 && <details className="material-entry-disclosure" open={receipt.some((field) => Boolean(String(savedValues[field.id] ?? "").trim()))}>
      <summary>Receipt details (optional)</summary>
      <div className="material-entry-disclosure-fields">
        {receipt.map((field) => <div key={field.id}>{field.node}</div>)}
      </div>
    </details>}
    {notes && !notes.required && <details className="material-entry-disclosure material-entry-disclosure--notes" open={Boolean(String(savedValues.notes ?? "").trim())}>
      <summary>Notes (optional)</summary>
      <div className="material-entry-disclosure-fields">{notes.node}</div>
    </details>}
  </>;
}
