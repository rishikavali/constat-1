import { canonicalDashboardTotalId, type DashboardTotalOption } from "./dashboard-totals";

export type DashboardSection = "daily" | "standing";
export type DashboardSectionPreference = {
  legacySelected: string[];
  updatedAt: string | null;
  dailySelected: string[] | null;
  dailyOffered: string[] | null;
  standingSelected: string[] | null;
  standingOffered: string[] | null;
};

const sharedDailyIds = new Set(["workforce:present", "workforce:absent", "workforce:labour"]);
const introducedAt: Record<string, string> = {
  // These commits first made the choices available. Older nonempty selections
  // cannot have explicitly switched them off; later legacy saves are ambiguous.
  "daily:daily-work-notes": "2026-11-10T21:42:26+05:30",
  "machinery-usage:daily": "2026-11-10T22:08:20+05:30",
  "machinery-usage:standing": "2026-11-10T22:08:20+05:30",
};

export function dashboardOptionInSection(id: string, section: DashboardSection) {
  const canonical = canonicalDashboardTotalId(id);
  if (canonical.startsWith("work-item:") || sharedDailyIds.has(canonical)) return true;
  if (canonical === "daily:daily-work-notes" || canonical === "machinery-usage:daily") return section === "daily";
  return section === "standing";
}

export function dashboardSectionOptions(options: DashboardTotalOption[], section: DashboardSection) {
  return options.filter(option => dashboardOptionInSection(option.id, section));
}

function sectionValues(preference: DashboardSectionPreference, section: DashboardSection) {
  return section === "daily"
    ? { selected: preference.dailySelected, offered: preference.dailyOffered }
    : { selected: preference.standingSelected, offered: preference.standingOffered };
}

export function visibleDashboardSectionIds(
  options: DashboardTotalOption[], preference: DashboardSectionPreference | null, section: DashboardSection,
) {
  const eligible = dashboardSectionOptions(options, section).map(option => option.id);
  if (!preference) return new Set(eligible);
  const values = sectionValues(preference, section);
  const chosen = values.selected ?? preference.legacySelected;
  // An empty saved selection is intentional, including on legacy rows.
  if (chosen.length === 0) return new Set<string>();
  const selected = new Set(chosen.map(canonicalDashboardTotalId));
  if (values.offered) {
    const offered = new Set(values.offered.map(canonicalDashboardTotalId));
    for (const id of eligible) if (!offered.has(id)) selected.add(id);
  } else if (values.selected === null && preference.updatedAt) {
    const savedAt = Date.parse(preference.updatedAt);
    if (Number.isFinite(savedAt)) for (const id of eligible) {
      const introduced = introducedAt[id];
      if (introduced && savedAt < Date.parse(introduced)) selected.add(id);
    }
  }
  return new Set(eligible.filter(id => selected.has(id)));
}

function retainedAndVisible(
  options: DashboardTotalOption[], preference: DashboardSectionPreference | null,
  section: DashboardSection, visible: Iterable<string>,
) {
  const eligible = new Set(dashboardSectionOptions(options, section).map(option => option.id));
  const prior = preference ? sectionValues(preference, section).selected ?? preference.legacySelected : [];
  const retained = prior.map(canonicalDashboardTotalId)
    .filter(id => dashboardOptionInSection(id, section) && !eligible.has(id));
  return [...new Set([...retained, ...[...visible].filter(id => eligible.has(id))])];
}

function offeredWithCurrent(
  options: DashboardTotalOption[], section: DashboardSection, prior: string[] | null,
) {
  return [...new Set([...(prior ?? []).map(canonicalDashboardTotalId),
    ...dashboardSectionOptions(options, section).map(option => option.id)])];
}

export function saveDashboardSectionChoice(
  options: DashboardTotalOption[], preference: DashboardSectionPreference | null,
  section: DashboardSection, selected: Iterable<string>, updatedAt: string,
): DashboardSectionPreference {
  // Materialize both halves of a shared legacy preference at the same time.
  // Saving one half then cannot change the other half's legacy cutoff date.
  const dailyVisible = section === "daily" ? selected : visibleDashboardSectionIds(options, preference, "daily");
  const standingVisible = section === "standing" ? selected : visibleDashboardSectionIds(options, preference, "standing");
  const dailySelected = section === "daily" || preference?.dailySelected === null || !preference
    ? retainedAndVisible(options, preference, "daily", dailyVisible) : preference.dailySelected;
  const standingSelected = section === "standing" || preference?.standingSelected === null || !preference
    ? retainedAndVisible(options, preference, "standing", standingVisible) : preference.standingSelected;
  return {
    legacySelected: preference?.legacySelected ?? [], updatedAt,
    dailySelected,
    dailyOffered: section === "daily" || preference?.dailyOffered === null || !preference
      ? offeredWithCurrent(options, "daily", preference?.dailyOffered ?? null) : preference.dailyOffered,
    standingSelected,
    standingOffered: section === "standing" || preference?.standingOffered === null || !preference
      ? offeredWithCurrent(options, "standing", preference?.standingOffered ?? null) : preference.standingOffered,
  };
}

export function demoDashboardSectionsKey(actorId: string, projectId: string) {
  return `constat.dashboard-totals.v2:demo:${actorId}:${projectId}`;
}
