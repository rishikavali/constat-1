export { calculatedDieselAmount, dieselAmount, recordedDieselAmounts } from "../../shared/machinery-calculations";

export function dieselDisplayRate(record: {
  amount?: number | null;
  litres: number;
  costPerLitre?: number | null;
}): number | null {
  if (typeof record.costPerLitre === "number" && Number.isFinite(record.costPerLitre) && record.costPerLitre >= 0)
    return record.costPerLitre;
  if (typeof record.amount === "number" && Number.isFinite(record.amount) && record.litres > 0)
    return record.amount / record.litres;
  return null;
}
