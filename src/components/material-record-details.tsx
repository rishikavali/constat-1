import { displayDate, number } from "@/lib/format";

type SavedDetail = { label: string; value: string };

/** Shared presentation for legacy and versioned material receipts and consumption. */
export function MaterialRecordDetails({
  date, type, quantity, unit, supplier, reference, notes, additional = [], createdAt, updatedAt,
}: {
  date: string;
  type: string;
  quantity: string | number;
  unit: string;
  supplier?: string;
  reference?: string;
  notes?: string;
  additional?: SavedDetail[];
  createdAt?: string;
  updatedAt?: string;
}) {
  const savedAdditional = additional.filter(({ value }) => value.trim());
  const timestamp = (value: string) => new Date(value).toLocaleString("en-IN");
  return <>
    <dl className="details material-record-details">
      <div><dt>Date</dt><dd>{displayDate(date)}</dd></div>
      <div><dt>Transaction type</dt><dd>{type}</dd></div>
      <div><dt>Quantity</dt><dd className="material-record-quantity"><span>{number(Number(quantity), 6)}</span><span>{unit}</span></dd></div>
      {supplier?.trim() && <div><dt>Supplier</dt><dd>{supplier}</dd></div>}
      {reference?.trim() && <div><dt>Reference</dt><dd>{reference}</dd></div>}
      {notes?.trim() && <div><dt>Notes</dt><dd>{notes}</dd></div>}
    </dl>
    {savedAdditional.length > 0 && <details className="material-record-disclosure">
      <summary>Additional saved details</summary>
      <dl className="details material-record-details">
        {savedAdditional.map(({ label, value }, index) => <div key={`${label}-${index}`}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
    </details>}
    {(createdAt || updatedAt) && <div className="material-record-history">
      {createdAt && <span>Created {timestamp(createdAt)}</span>}
      {updatedAt && updatedAt !== createdAt && <span>Last updated {timestamp(updatedAt)}</span>}
    </div>}
  </>;
}
