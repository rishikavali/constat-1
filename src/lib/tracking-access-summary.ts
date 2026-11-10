type AccessGroup = {
  id: string;
  name: string;
  items: { id: string; label: string }[];
};

export type CurrentAccessLevel = "edit" | "view" | "none";

export function currentTrackingAccess(
  groups: AccessGroup[],
  saved: { viewIds: readonly string[]; editIds: readonly string[] },
  readOnly: boolean,
) {
  const visible = new Set(saved.viewIds);
  const editable = new Set(saved.editIds);
  const seen = new Set<string>();
  const counts = { edit: 0, view: 0, none: 0 };
  const listedGroups = groups.map((group) => ({
    id: group.id,
    name: group.name,
    items: group.items.flatMap((item) => {
      if (seen.has(item.id)) return [];
      seen.add(item.id);
      const level: CurrentAccessLevel = !visible.has(item.id)
        ? "none"
        : editable.has(item.id) && !readOnly ? "edit" : "view";
      counts[level] += 1;
      return [{ ...item, level }];
    }),
  })).filter((group) => group.items.length);
  return { groups: listedGroups, counts };
}
