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
      <div className="material-record-detail-pair">
        <div><dt>Quantity</dt><dd>{number(Number(quantity), 6)}</dd></div>
        <div><dt>Unit</dt><dd>{unit}</dd></div>
      </div>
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
    {createdAt && <details className="material-record-disclosure">
      <summary>Record history</summary>
      <dl className="details material-record-details">
        <div><dt>Created</dt><dd>{timestamp(createdAt)}</dd></div>
        {updatedAt && updatedAt !== createdAt && <div><dt>Last updated</dt><dd>{timestamp(updatedAt)}</dd></div>}
      </dl>
    </details>}
  </>;
}
