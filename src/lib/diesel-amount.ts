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

/** New fills use a litre rate; currency is rounded once at the entry total. */
export function calculatedDieselAmount(litres: number, rate: number): number | null {
  if (!Number.isFinite(litres) || litres <= 0 || litres > 1e9 || !Number.isFinite(rate) || rate < 0 || rate > 1e9) return null;
  // The stored litre and rate columns have six decimal places. Calculate cents
  // from those stored precisions so the client agrees with Postgres numeric.
  const scale = 1_000_000n;
  const litreMicros = BigInt(Math.round(litres * Number(scale)));
  const rateMicros = BigInt(Math.round(rate * Number(scale)));
  const cents = (litreMicros * rateMicros * 100n + scale * scale / 2n) / (scale * scale);
  return Number(cents) / 100;
}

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
