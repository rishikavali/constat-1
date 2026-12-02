import { describe, expect, it } from "vitest";
import { accessItemIds, changeSelectedAccess, changeWorkSheetAccess, nextAccessChoice, selectedAccess, selectedItemAccess } from "@/lib/tracking-access-selection";
import { WHOLE_WORK_SHEET } from "@/lib/whole-work-sheet-access";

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
    expect(selectedItemAccess(sheet, saved)).toBe("mixed");
    expect(saved).toEqual(before);
    expect(selectedAccess(["work-log"], saved)).toBe("view");
    expect(selectedAccess(["custom:earth"], saved)).toBe("edit");
    expect(selectedAccess(["custom:steel"], saved)).toBe("none");
  });

  it("replaces legacy Work Sheet grants only when the Work Sheet row changes", () => {
    const retained = { viewIds: ["work", "custom:unrelated", "steel", "daily-work-notes"], editIds: ["work", "steel"] };
    const saved = { viewIds: [...retained.viewIds, "work-log", "custom:earth"], editIds: [...retained.editIds, "custom:earth"] };
    const unchanged = changeSelectedAccess(saved, ["daily-work-notes"], "edit");
    expect(selectedItemAccess(sheet, unchanged)).toBe("mixed");
    const view = changeWorkSheetAccess(saved, accessItemIds(sheet), "view");
    expect(view).toEqual({ viewIds: [...retained.viewIds, WHOLE_WORK_SHEET], editIds: retained.editIds });
    const withNewItem = { ...sheet, members: [...sheet.members, { id: "custom:future", label: "Future item" }] };
    expect(selectedItemAccess(withNewItem, view)).toBe("view");
    const edit = changeWorkSheetAccess(view, accessItemIds(sheet), "edit");
    expect(edit).toEqual({ viewIds: view.viewIds, editIds: [...retained.editIds, WHOLE_WORK_SHEET] });
    expect(selectedItemAccess(withNewItem, edit)).toBe("edit");
    expect(changeWorkSheetAccess(edit, accessItemIds(sheet), "none")).toEqual(retained);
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
