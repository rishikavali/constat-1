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
