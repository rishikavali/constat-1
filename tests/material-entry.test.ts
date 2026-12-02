import { describe, expect, it } from "vitest";
import { fields } from "@/components/form-fields";
import { materialEntryPayload } from "@/lib/material-entry";
import { materialSchema, materials } from "@/lib/models";

const base = {
  id: "entry-test",
  projectId: "site-test",
  createdAt: "2026-10-14T00:00:00.000Z",
  updatedAt: "2026-10-14T00:00:00.000Z",
  type: "Received",
  quantity: 2,
  date: "2026-10-14",
  supplier: "Supplier",
  reference: "Challan 123",
  vehicle: "Truck 123",
  notes: "",
};

describe("shared material transaction dialog", () => {
  for (const material of materials) {
    it(`${material}: receipt and consumption fields follow the selected type`, () => {
      const visible = (type: string) =>
        fields
          .transactions!.filter(
            (f) =>
              f.key !== "material" &&
              (!f.visible || f.visible({ material, type })),
          )
          .map((f) => f.key);
      expect(visible("Received")).toEqual([
        "date",
        "type",
        "quantity",
        "supplier",
        "reference",
        "notes",
      ]);
      expect(visible("Consumed")).toEqual([
        "date",
        "type",
        "quantity",
        "notes",
      ]);
      expect(visible("Received")).toContain("supplier");
      expect(
        fields
          .transactions!.filter((f) =>
            ["supplier", "reference", "notes"].includes(f.key),
          )
          .every((f) => f.optional),
      ).toBe(true);
    });

    it(`${material}: hidden invalid receipt drafts cannot block or leak into a new consumption`, () => {
      const draft = {
        ...base,
        material,
        type: "Consumed",
        supplier: "x".repeat(2001),
        reference: "stale",
        vehicle: "stale",
      };
      const parsed = materialSchema.parse(materialEntryPayload(draft));
      expect(parsed).toMatchObject({
        supplier: "",
        reference: "",
        vehicle: "",
        area: "",
        quantity: 2,
      });
      expect(
        materialSchema.safeParse(
          materialEntryPayload({ ...draft, type: "Received" }),
        ).success,
      ).toBe(false);
      // Switching back restores the receipt draft, rather than clearing form state.
      expect(draft.reference).toBe("stale");
      expect(
        materialSchema.parse(materialEntryPayload({ ...base, material })),
      ).toMatchObject({
        supplier: "Supplier",
        reference: "Challan 123",
        vehicle: "Truck 123",
      });
    });
  }

  it("preserves original metadata and legacy steel area when an existing record is edited or changes type", () => {
    const existing = materialSchema.parse({
      ...base,
      material: "Steel",
      area: "Foundation",
      legacyAreaMissing: true,
    });
    for (const type of ["Received", "Consumed"]) {
      const parsed = materialSchema.parse(
        materialEntryPayload(
          {
            ...existing,
            type,
            supplier: "unsaved draft",
            reference: "changed draft",
            vehicle: "changed draft",
            notes: "Edited",
          },
          existing,
        ),
      );
      expect(parsed).toMatchObject({
        area: "Foundation",
        legacyAreaMissing: true,
        notes: "Edited",
      });
      if (type === "Consumed")
        expect(parsed).toMatchObject({
          supplier: "Supplier",
          reference: "Challan 123",
          vehicle: "Truck 123",
        });
      else {
        expect(parsed.supplier).toBe("unsaved draft");
        expect(parsed.vehicle).toBe("Truck 123");
      }
    }
    const oldConsumption = { ...existing, type: "Consumed" as const };
    expect(
      materialSchema.parse(
        materialEntryPayload(
          { ...oldConsumption, notes: "New note" },
          oldConsumption,
        ),
      ),
    ).toMatchObject({
      supplier: existing.supplier,
      reference: existing.reference,
      vehicle: existing.vehicle,
    });
  });

  it("still requires a valid date and positive quantity", () => {
    for (const invalid of [
      { quantity: 0 },
      { quantity: -1 },
      { date: "" },
      { date: "2026-02-30" },
    ]) {
      expect(
        materialSchema.safeParse(
          materialEntryPayload({
            ...base,
            material: "Cement",
            type: "Consumed",
            ...invalid,
          }),
        ).success,
      ).toBe(false);
    }
  });
});
