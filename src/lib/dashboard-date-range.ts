import { shiftDay } from "./format";

export function kolkataDay(instant: Date | string = new Date()) {
  const date = new Date(instant);
  if (!Number.isFinite(date.getTime())) throw new Error("Invalid access date.");
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (name: string) => parts.find((p) => p.type === name)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function isCalendarDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(`${day}T00:00:00Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day
  );
}

/** Apply before calculating summaries, including when a range is restored. */
export function boundedDashboardRange(
  from: string,
  to: string,
  minimum: string | null,
  now: string,
) {
  const start = isCalendarDay(from) ? from : minimum || now;
  const lower = minimum && minimum <= now ? minimum : minimum ? now : null;
  const boundedFrom =
    start > now ? now : lower && start < lower ? lower : start;
  const end = isCalendarDay(to) ? to : now;
  const boundedTo = end > now ? now : end;
  return {
    from: boundedFrom,
    to: boundedTo < boundedFrom ? boundedFrom : boundedTo,
  };
}

export function readableDateValue(text: string) {
  const match = text.trim().match(/^(\d{1,2})\s+([a-z]{3,4})\s+(\d{4})$/i);
  if (!match) return null;
  const month = "jan feb mar apr may jun jul aug sep oct nov dec"
    .split(" ")
    .indexOf(match[2].toLowerCase().replace(/^sept$/, "sep"));
  if (month < 0) return null;
  const day = `${match[3]}-${String(month + 1).padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  return isCalendarDay(day) ? day : null;
}

export function dateInputError(day: string | null, min?: string, max?: string) {
  if (!day || !isCalendarDay(day)) return "Use a date like 11 Oct 2026.";
  if (min && day < min) return `Choose ${displayBound(min)} or later.`;
  if (max && day > max) return `Choose ${displayBound(max)} or earlier.`;
  return null;
}
function displayBound(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function dashboardPresetRange(
  preset: string,
  minimum: string | null,
  now: string,
) {
  const start =
    preset === "Since site start"
      ? minimum || now
      : preset === "7 days"
      ? shiftDay(now, -6)
      : preset === "30 days"
        ? shiftDay(now, -29)
        : preset === "Custom"
          ? minimum || now
          : now;
  return boundedDashboardRange(start, now, minimum, now);
}
