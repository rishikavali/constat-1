// Work Sheet quantities are saved as decimal text, including inputs in exponent notation.
export function workQuantityDecimals(raw: string) {
  const [mantissa, exponent = "0"] = raw.trim().toLowerCase().split("e");
  const fraction = mantissa.split(".")[1]?.replace(/0+$/, "") ?? "";
  return Math.max(0, fraction.length - Number(exponent));
}

export function formatWorkQuantity(value: string | number | null | undefined, decimals?: number) {
  if (value == null || (typeof value === "string" && !value.trim()) || !Number.isFinite(Number(value))) return "—";
  const digits = decimals ?? workQuantityDecimals(String(value));
  const formatter = new Intl.NumberFormat("en-IN", { maximumFractionDigits: Math.min(digits, 100) });
  return formatter.format(typeof value === "string" ? value.trim() as `${number}` : value);
}
