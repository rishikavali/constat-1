// Quantities can be stored as numbers or decimal text, including exponent notation.
export function quantityDecimals(raw: string | number) {
  const [mantissa, exponent = "0"] = String(raw).trim().toLowerCase().split("e");
  const fraction = mantissa.split(".")[1]?.replace(/0+$/, "") ?? "";
  return Math.max(0, fraction.length - Number(exponent));
}

// For a sum, pass the greatest precision among the included records to hide floating-point tails.
export function formatQuantity(value: string | number | null | undefined, decimals?: number) {
  if (value == null || (typeof value === "string" && !value.trim()) || !Number.isFinite(Number(value))) return "—";
  const digits = decimals ?? quantityDecimals(value);
  const formatter = new Intl.NumberFormat("en-IN", { maximumFractionDigits: Math.min(digits, 100) });
  return formatter.format(typeof value === "string" ? value.trim() as `${number}` : value);
}
