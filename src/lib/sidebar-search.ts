// Filter only the caller's already-visible, permission-checked navigation.
// Keep group instances mounted so searching cannot discard collapse preferences.
export function searchSidebarGroups<
  T extends { id: string; label: string; items: { label: string }[] },
>(groups: T[], value: string) {
  const query = value.trim().toLowerCase();
  return groups.map((group) => {
    if (
      !query ||
      group.id === "dashboard" ||
      group.id === "settings" ||
      group.label.toLowerCase().includes(query)
    ) {
      return { ...group, hidden: false };
    }
    const items = group.items.filter((item) =>
      item.label.toLowerCase().includes(query),
    );
    return { ...group, items, hidden: items.length === 0 };
  });
}

export function trackingSearchEmptyMessage(
  query: string,
  employeeHasSiteAccess: boolean,
  assignedMetricIds: readonly string[] | null,
) {
  if (query.trim()) return "No matching groups or metrics";
  if (employeeHasSiteAccess && assignedMetricIds?.length === 0)
    return "No tracking access assigned for this site. Ask your site administrator for access.";
  return "No active tracking groups or metrics for this site.";
}
