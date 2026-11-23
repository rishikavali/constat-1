import { dashboardPresetRange, isCalendarDay } from "./dashboard-date-range";
import { displayDate, shortDate } from "./format";

export type ReportingPreset = "Today" | "7 days" | "30 days" | "All time" | "Custom" | "Since site start";
export type ReportingPeriod = {
  preset: ReportingPreset;
  from?: string;
  to?: string;
  // A drill-down can use the exact effective dates of the source report.
  bounds?: { from: string; to: string };
};

export const defaultReportingPeriod: ReportingPeriod = { preset: "Today" };
export const defaultDashboardStandingPeriod: ReportingPeriod = { preset: "All time" };

export function linkedReportingPeriod(params: Pick<URLSearchParams, "get">): ReportingPeriod | null {
  const preset = params.get("period");
  if (!preset) return null;
  const start = params.get("rangeFrom");
  const end = params.get("rangeTo");
  const bounds = start !== null && end !== null &&
    (!start || isCalendarDay(start)) && (!end || isCalendarDay(end))
    ? { from: start, to: end } : undefined;
  const exact = bounds ? { bounds } : {};
  if (preset === "Custom") {
    const from = params.get("from");
    const to = params.get("to");
    return from && to && isCalendarDay(from) && isCalendarDay(to) && from <= to
      ? { preset, from, to, ...exact } : null;
  }
  return ["Today", "7 days", "30 days", "All time"].includes(preset)
    ? { preset: preset as ReportingPreset, ...exact } : null;
}

export function withReportingPeriod(href: string, period: ReportingPeriod, employeeId?: string) {
  const url = new URL(href, "https://constat.invalid");
  url.searchParams.set("period", period.preset);
  if (period.preset === "Custom") {
    url.searchParams.set("from", period.from ?? "");
    url.searchParams.set("to", period.to ?? "");
  } else {
    url.searchParams.delete("from");
    url.searchParams.delete("to");
  }
  if (employeeId) url.searchParams.set("employeeId", employeeId);
  if (period.bounds) {
    url.searchParams.set("rangeFrom", period.bounds.from);
    url.searchParams.set("rangeTo", period.bounds.to);
  } else {
    url.searchParams.delete("rangeFrom");
    url.searchParams.delete("rangeTo");
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

export function parseDashboardStandingPeriod(value: string | null): ReportingPeriod {
  if (!value) return defaultDashboardStandingPeriod;
  try {
    const parsed: unknown = JSON.parse(value);
    if (parsed && typeof parsed === "object" && "preset" in parsed) {
      if (parsed.preset === "Since site start") return defaultDashboardStandingPeriod;
      if (["Today", "7 days", "30 days", "All time", "Custom"].includes(String(parsed.preset)))
        return parseReportingPeriod(value);
    }
  } catch { /* An invalid stored selection uses the Dashboard default. */ }
  return defaultDashboardStandingPeriod;
}

export function parseReportingPeriod(value: string | null): ReportingPeriod {
  if (!value) return defaultReportingPeriod;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || !("preset" in parsed)) return defaultReportingPeriod;
    const candidate = parsed as Record<string, unknown>;
    if (["Today", "7 days", "30 days", "All time"].includes(String(candidate.preset)))
      return { preset: candidate.preset as ReportingPreset };
    if (candidate.preset === "Custom" && typeof candidate.from === "string" &&
        typeof candidate.to === "string" && isCalendarDay(candidate.from) &&
        isCalendarDay(candidate.to) && candidate.from <= candidate.to)
      return { preset: "Custom", from: candidate.from, to: candidate.to };
  } catch {
    // Ignore malformed preferences; they must never affect record dates.
  }
  return defaultReportingPeriod;
}

export function reportingRange(period: ReportingPeriod, now: string, minimum: string | null) {
  if (period.bounds) {
    const { from, to } = period.bounds;
    return { from: minimum && from < minimum ? minimum : from, to };
  }
  if (period.preset === "Since site start") return { from: minimum ?? "", to: now };
  if (period.preset === "All time") return { from: minimum ?? "", to: "" };
  if (period.preset === "Custom") {
    const from = period.from ?? now;
    const to = period.to ?? now;
    // Keep the requested end date when the whole range predates this site's
    // paid boundary. An inverted effective range yields no records.
    return { from: minimum && from < minimum ? minimum : from, to };
  }
  return dashboardPresetRange(period.preset, minimum, now);
}

export function dashboardStandingRange(period: ReportingPeriod, now: string, start: string | null) {
  return period.preset === "All time"
    ? { from: start ?? "", to: now }
    : reportingRange(period, now, start);
}

export function selectedReportingRange(period: ReportingPeriod, effective: { from: string; to: string }) {
  return period.preset === "Custom"
    ? { from: period.from ?? effective.from, to: period.to ?? effective.to }
    : effective;
}

export function mobileReportingLabel(period: ReportingPeriod, selected: { from: string; to: string }, showAllTimeDates = false) {
  if (period.preset === "All time" && !showAllTimeDates) return "All time";
  const { from, to } = selected;
  if (!from || !to) return period.preset;
  const dates = from === to
    ? displayDate(from)
    : `${from.slice(0, 4) === to.slice(0, 4) ? shortDate(from) : displayDate(from)} – ${displayDate(to)}`;
  return `${period.preset} · ${dates}`;
}
