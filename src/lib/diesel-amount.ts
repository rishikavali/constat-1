/** Prefer the saved total; older fills retain their recorded litre price. */
export function dieselAmount(record: {
  amount?: number | null;
  litres: number;
  costPerLitre?: number | null;
}): number | null {
  if (typeof record.amount === "number" && Number.isFinite(record.amount))
    return record.amount;
  if (Number.isFinite(record.litres) && typeof record.costPerLitre === "number" && Number.isFinite(record.costPerLitre))
    return Math.round(record.litres * record.costPerLitre * 100) / 100;
  return null;
}
