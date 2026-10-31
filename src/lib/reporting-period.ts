import { boundedDashboardRange, dashboardPresetRange, isCalendarDay } from "./dashboard-date-range";

export type ReportingPreset = "Today" | "7 days" | "30 days" | "All time" | "Custom";
export type ReportingPeriod = { preset: ReportingPreset; from?: string; to?: string };

export const defaultReportingPeriod: ReportingPeriod = { preset: "Today" };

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
  if (period.preset === "All time") return { from: minimum ?? "", to: "" };
  if (period.preset === "Custom")
    return boundedDashboardRange(period.from ?? now, period.to ?? now, minimum, now);
  return dashboardPresetRange(period.preset, minimum, now);
}
