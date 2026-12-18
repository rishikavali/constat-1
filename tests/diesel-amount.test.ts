import { describe, expect, it } from "vitest";
import { calculatedDieselAmount, dieselAmount, dieselDisplayRate } from "../src/lib/diesel-amount";
import { dieselSchema } from "../src/lib/models";
import { statistics } from "../src/lib/statistics";
import { createSeed } from "../src/lib/seed";

describe("diesel total amount", () => {
  it("uses a saved total, including zero, and derives older totals only from saved prices", () => {
    expect(dieselAmount({ litres: 45, costPerLitre: 95, amount: 4275 })).toBe(4275);
    expect(dieselAmount({ litres: 45, costPerLitre: 95, amount: 0 })).toBe(0);
    expect(dieselAmount({ litres: 45, costPerLitre: 95, amount: null })).toBe(4275);
    expect(dieselAmount({ litres: 45, costPerLitre: null, amount: null })).toBeNull();
  });

  it("rejects negative quantities and amounts, and uses the entered total in summaries", () => {
    const db = createSeed("data:image/png;base64,test");
    const original = db.diesel[0];
    expect(dieselSchema.safeParse({ ...original, amount: -1 }).success).toBe(false);
    expect(dieselSchema.safeParse({ ...original, litres: -1, amount: 10 }).success).toBe(false);
    expect(dieselSchema.safeParse({ ...original, amount: 0, costPerLitre: 0 }).success).toBe(true);
    db.diesel = [{ ...original, amount: 1234, costPerLitre: 1 }];
    expect(statistics(db, original.projectId, original.date, original.date).cost).toBe(1234);
  });

  it("calculates a new fill to currency precision and allows no photos", () => {
    const original = createSeed("data:image/png;base64,test").diesel[0];
    expect(calculatedDieselAmount(45, 95)).toBe(4275);
    expect(calculatedDieselAmount(0.25, 95.17)).toBe(23.79);
    expect(calculatedDieselAmount(1.005, 1)).toBe(1.01);
    expect(calculatedDieselAmount(64.0002495, 100)).toBe(6400.03);
    expect(calculatedDieselAmount(45, -1)).toBeNull();
    expect(calculatedDieselAmount(Number.NaN, 95)).toBeNull();
    expect(dieselSchema.safeParse({ ...original, litres: 45, costPerLitre: 95,
      amount: 4275, photo: "", billPhoto: "" }).success).toBe(true);
  });

  it("derives only a supported historical display rate", () => {
    expect(dieselDisplayRate({ litres: 45, amount: 4275, costPerLitre: null })).toBe(95);
    expect(dieselDisplayRate({ litres: 0, amount: 4275, costPerLitre: null })).toBeNull();
    expect(dieselDisplayRate({ litres: 45, amount: null, costPerLitre: null })).toBeNull();
  });
});
