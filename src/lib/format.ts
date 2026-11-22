import { businessDay } from "./entry-edit-window";

export const number = (v: number, digits = 2) =>
  new Intl.NumberFormat("en-IN", { maximumFractionDigits: digits }).format(v);
export const money = (v: number) => `₹${number(v)}`;
export function today() {
  return businessDay();
}
export function shiftDay(day: string, offset: number) {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}
export const displayDate = (day: string) =>
  new Date(day + "T00:00:00Z").toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
export const shortDate = (day: string) =>
  new Date(day + "T00:00:00Z").toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  });
export const displayTimestamp = (value: string) =>
  new Date(value).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric",
    hour: "numeric", minute: "2-digit",
  });
export const inRange = (day: string, from: string, to: string) =>
  (!from || day >= from) && (!to || day <= to);
