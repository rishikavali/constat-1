export function calculatedMeterUsage(openingText: string, closingText: string): number | null {
  if (!openingText.trim() || !closingText.trim()) return null;
  const opening = Number(openingText), closing = Number(closingText);
  if (!Number.isFinite(opening) || !Number.isFinite(closing) || opening < 0 || closing < opening) return null;
  return Math.round((closing - opening) * 1_000_000) / 1_000_000;
}

export function meterUsageGap(openingText: string, previousClosing: number | undefined, unit: string) {
  if (!openingText.trim() || previousClosing === undefined) return null;
  const opening = Number(openingText);
  if (!Number.isFinite(opening) || opening < 0 || !Number.isFinite(previousClosing) || previousClosing < 0) return null;
  const tolerance = /^(h|hours)$/i.test(unit) ? 200_000 : /^(km|kilometres|kilometers)$/i.test(unit) ? 1_200_000 : null;
  if (tolerance === null) return null;
  const difference = opening - previousClosing;
  const micros = Math.round(Math.abs(difference) * 1_000_000);
  if (micros <= tolerance) return null;
  return difference > 0 ? { kind: "unreported" as const, quantity: micros / 1_000_000 } : { kind: "check" as const };
}

const dieselScale = 1_000_000n;

// PostgreSQL rounds the decimal sent in JSON to six places before its trigger runs.
function dieselMicros(value: number) {
  const [decimal, exponent = "0"] = value.toString().split("e");
  const [whole, fraction = ""] = decimal.split(".");
  const coefficient = BigInt(whole + fraction);
  const shift = 6 + Number(exponent) - fraction.length;
  if (shift >= 0) return coefficient * 10n ** BigInt(shift);
  const divisor = 10n ** BigInt(-shift);
  return (coefficient + divisor / 2n) / divisor;
}

export function dieselStorageNumber(value: number) {
  return Number(`${dieselMicros(value)}e-6`);
}

/** New fills use a litre rate. Round using the stored precisions. */
export function calculatedDieselAmount(litres: number, rate: number): number | null {
  if (!Number.isFinite(litres) || litres <= 0 || litres > 1e9 || !Number.isFinite(rate) || rate < 0 || rate > 1e9) return null;
  const scaleSquared = dieselScale * dieselScale;
  const cents = (dieselMicros(litres) * dieselMicros(rate) * 100n + scaleSquared / 2n) / scaleSquared;
  return Number(cents) / 100;
}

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
export function recordedDieselAmounts(values: { litres?: string; costPerLitre?: string; amount?: string }) {
  const optionalNumber = (value?: string) => value?.trim() && Number.isFinite(Number(value)) ? Number(value) : null;
  const quantity = optionalNumber(values.litres);
  const amount = optionalNumber(values.amount) ??
    (quantity === null ? null : dieselAmount({ litres: quantity, costPerLitre: optionalNumber(values.costPerLitre) }));
  return { quantity, amount };
}
