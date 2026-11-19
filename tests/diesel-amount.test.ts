import { describe, expect, it } from "vitest";
import { dieselAmount } from "../src/lib/diesel-amount";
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
});
