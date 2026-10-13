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
  const boundedFrom = minimum && start < minimum ? minimum : start;
  const end = isCalendarDay(to) ? to : now;
  return { from: boundedFrom, to: end < boundedFrom ? boundedFrom : end };
}

export function dashboardPresetRange(
  preset: string,
  minimum: string | null,
  now: string,
) {
  const start =
    preset === "7 days"
      ? shiftDay(now, -6)
      : preset === "30 days"
        ? shiftDay(now, -29)
        : preset === "Custom"
          ? minimum || now
          : now;
  return boundedDashboardRange(start, now, minimum, now);
}
