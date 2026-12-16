import { z } from "zod";
import { labourCountLimit, labourDescriptionLimit, labourZoneLimit, labourZoneTotal } from "./labour-zones";

export const labourZonesSchema = z.array(z.object({
  description: z.string().trim().min(1).max(labourDescriptionLimit),
  count: z.number().int().min(0).max(labourCountLimit),
}).strict()).min(1).max(labourZoneLimit).refine(
  zones => labourZoneTotal(zones) <= labourCountLimit,
  "Total labourers must be 100,000 or fewer.",
);
