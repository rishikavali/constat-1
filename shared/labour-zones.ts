export const labourCountLimit = 100_000;
export const labourZoneLimit = 100;
export const labourDescriptionLimit = 2_000;

export type LabourZones = { description: string; count: number }[];
export type LabourZoneDraft = { description: string; count: string };
export const blankLabourZone: LabourZoneDraft = { description: "", count: "" };

export function labourZoneDrafts(zones?: LabourZones | null): LabourZoneDraft[] {
  return zones?.map(zone => ({ description: zone.description, count: String(zone.count) })) ?? [];
}

export function labourZoneTotal(zones: readonly { count: number | string }[]) {
  return zones.reduce((total, zone) => total + (/^\d+$/.test(String(zone.count).trim()) ? Number(zone.count) : 0), 0);
}

export function parseLabourZoneDrafts(zones: LabourZoneDraft[]): LabourZones {
  if (zones.length === 0 || zones.length > labourZoneLimit)
    throw new Error(`Enter between 1 and ${labourZoneLimit} zones.`);
  const parsed = zones.map((zone, index) => {
    const description = zone.description.trim();
    const count = Number(zone.count);
    if (!description) throw new Error(`Enter a description for zone ${index + 1}.`);
    if (description.length > labourDescriptionLimit)
      throw new Error(`Use ${labourDescriptionLimit} characters or fewer for zone ${index + 1}.`);
    if (!/^\d+$/.test(zone.count.trim()) || count > labourCountLimit)
      throw new Error(`Enter a whole number from 0 to 100,000 for zone ${index + 1}.`);
    return { description, count };
  });
  if (labourZoneTotal(parsed) > labourCountLimit) throw new Error("Total labourers must be 100,000 or fewer.");
  return parsed;
}
