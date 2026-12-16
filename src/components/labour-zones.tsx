"use client";

import { Plus, Trash2 } from "lucide-react";
import { number } from "@/lib/format";
import { blankLabourZone, labourCountLimit, labourDescriptionLimit, labourZoneLimit, labourZoneTotal,
  type LabourZoneDraft, type LabourZones } from "../../shared/labour-zones";
import { Button, Field } from "./ui";

export function LabourZoneFields({ zones, change, savedCount }: {
  zones: LabourZoneDraft[]; change: (next: LabourZoneDraft[]) => void; savedCount?: number;
}) {
  const update = (index: number, patch: Partial<LabourZoneDraft>) =>
    change(zones.map((zone, position) => position === index ? { ...zone, ...patch } : zone));
  return <section className="labour-zone-fields">
    <div className="labour-zone-header">
      <h3>Zones</h3>
      <Button type="button" variant="secondary" disabled={zones.length >= labourZoneLimit} onClick={() => change([...zones, blankLabourZone])}>
        <Plus size={16} aria-hidden="true" /> Add zone
      </Button>
    </div>
    {zones.map((zone, index) => <div className="labour-zone-row" key={index}>
      <Field label={`Zone ${index + 1} description`} required>
        <input value={zone.description} maxLength={labourDescriptionLimit} onChange={event => update(index, { description: event.target.value })} />
      </Field>
      <Field label="Labourers" required>
        <input aria-label={`Zone ${index + 1} labourers`} type="number" min={0} max={labourCountLimit} step={1} inputMode="numeric"
          value={zone.count} onChange={event => update(index, { count: event.target.value })} />
      </Field>
      {zones.length > 1 && <Button type="button" variant="secondary" aria-label={`Remove zone ${index + 1}`}
        onClick={() => change(zones.filter((_, position) => position !== index))}><Trash2 size={16} aria-hidden="true" /></Button>}
    </div>)}
    <div className="labour-zone-total"><strong>Total labourers</strong>
      <output aria-live="polite">{number(zones.length ? labourZoneTotal(zones) : savedCount ?? 0, 0)}</output>
    </div>
  </section>;
}

export function LabourZoneDetails({ count, zones }: { count: number; zones?: LabourZones }) {
  return <>
    <div><dt>Total labourers</dt><dd><strong>{number(count, 0)}</strong></dd></div>
    {zones?.map((zone, index) => <div className="labour-zone-detail" key={index}>
      <dt>{zone.description}<small>Zone {index + 1}</small></dt>
      <dd>{number(zone.count, 0)} {zone.count === 1 ? "person" : "people"}</dd>
    </div>)}
  </>;
}
