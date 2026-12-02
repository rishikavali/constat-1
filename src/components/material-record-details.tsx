import { displayDate, number } from "@/lib/format";

type SavedDetail = { label: string; value: string };

/** Shared presentation for legacy and versioned material receipts and consumption. */
export function MaterialRecordDetails({
  date, type, quantity, unit, supplier, reference, notes, additional = [],
}: {
  date: string;
  type: string;
  quantity: string | number;
  unit: string;
  supplier?: string;
  reference?: string;
  notes?: string;
  additional?: SavedDetail[];
}) {
  const savedAdditional = additional.filter(({ value }) => value.trim());
  const quantityText = String(quantity).trim() && Number.isFinite(Number(quantity)) ? number(Number(quantity), 6) : "—";
  return <>
    <dl className="details material-record-details">
      <div><dt>Date</dt><dd>{displayDate(date)}</dd></div>
      <div><dt>Transaction type</dt><dd>{type}</dd></div>
      <div><dt>Quantity</dt><dd className="material-record-quantity"><span>{quantityText}</span><span>{unit}</span></dd></div>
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
  </>;
}
