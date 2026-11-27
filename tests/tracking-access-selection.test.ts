import { describe, expect, it } from "vitest";
import { accessItemIds, changeSelectedAccess, nextAccessChoice, selectedAccess } from "@/lib/tracking-access-selection";

const sheet = { id: "work-log", label: "Work Sheet", members: [
  { id: "work-log", label: "Work Sheet overview" },
  { id: "custom:earth", label: "EarthWork" },
  { id: "custom:steel", label: "Steel" },
] };

describe("tracking access selections", () => {
  it("cycles from No access through View only and View & edit, and starts Mixed at View only", () => {
    expect(nextAccessChoice("none")).toBe("view");
    expect(nextAccessChoice("view")).toBe("edit");
    expect(nextAccessChoice("edit")).toBe("none");
    expect(nextAccessChoice("mixed")).toBe("view");
  });

  it("shows differing grants as Mixed without changing them", () => {
    const saved = { viewIds: ["work-log", "custom:earth"], editIds: ["custom:earth"] };
    const before = structuredClone(saved);
    expect(selectedAccess(accessItemIds(sheet), saved)).toBe("mixed");
    expect(saved).toEqual(before);
    expect(selectedAccess(["work-log"], saved)).toBe("view");
    expect(selectedAccess(["custom:earth"], saved)).toBe("edit");
    expect(selectedAccess(["custom:steel"], saved)).toBe("none");
  });

  it("applies a Work Sheet choice to its current items, preserving unrelated and retained grants", () => {
    const retained = ["work", "custom:hidden", "custom:other-site", "steel", "daily-work-notes"];
    const saved = { viewIds: retained, editIds: ["work", "steel"] };
    const edited = changeSelectedAccess(saved, accessItemIds(sheet), "edit");
    expect(selectedAccess(accessItemIds(sheet), edited)).toBe("edit");
    expect(edited.viewIds).toEqual([...retained, "work-log", "custom:earth", "custom:steel"]);
    expect(edited.editIds).toEqual(["work", "steel", "work-log", "custom:earth", "custom:steel"]);
    expect(edited.viewIds).not.toContain("custom:future");
    const denied = changeSelectedAccess(edited, accessItemIds(sheet), "none");
    expect(denied).toEqual(saved);
  });

  it("lets an individual work item override its parent without changing the material with the same name", () => {
    const saved = { viewIds: ["steel", ...accessItemIds(sheet)], editIds: ["steel", ...accessItemIds(sheet)] };
    const changed = changeSelectedAccess(saved, ["custom:steel"], "none");
    expect(selectedAccess(accessItemIds(sheet), changed)).toBe("mixed");
    expect(selectedAccess(["steel"], changed)).toBe("edit");
    expect(selectedAccess(["custom:earth"], changed)).toBe("edit");
  });

  it.each([["employees", "non-technical-employees"], ["store-items", "stores"]])(
    "preserves independent grants within combined %s rows", (first, second) => {
      const saved = { viewIds: [first, second], editIds: [second] };
      expect(selectedAccess([first, second], saved)).toBe("mixed");
      const viewOnly = changeSelectedAccess(saved, [first, second], "view");
      expect(viewOnly).toEqual({ viewIds: [first, second], editIds: [] });
      expect(selectedAccess([first, second], viewOnly)).toBe("view");
    },
  );

  it("does not interpret an old Daily Work or edit-only grant as current viewing permission", () => {
    expect(selectedAccess(accessItemIds(sheet), { viewIds: ["work"], editIds: ["work", "work-log"] })).toBe("none");
  });
});
