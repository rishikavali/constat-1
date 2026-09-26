import { describe, expect, it } from "vitest";
import {
  ADDITIONAL_SITE_MONTHLY_PAISE,
  FIRST_SITE_MONTHLY_PAISE,
  midCycleAdditionQuote,
  monthlyCompanyTotalPaise,
} from "@/lib/company-billing";

describe("company-level pricing without entitlements", () => {
  it("prices the first site and unlimited additional sites on one company total", () => {
    expect(monthlyCompanyTotalPaise(0)).toBe(0);
    expect(monthlyCompanyTotalPaise(1)).toBe(FIRST_SITE_MONTHLY_PAISE);
    expect(monthlyCompanyTotalPaise(2)).toBe(559800);
    expect(monthlyCompanyTotalPaise(10)).toBe(2639000);
  });

  it("quotes a full immediate addition charge and the existing shared renewal", () => {
    const renewal = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    expect(midCycleAdditionQuote(1, 1, renewal)).toEqual({
      immediateChargePaise: ADDITIONAL_SITE_MONTHLY_PAISE,
      nextMonthlyTotalPaise: 559800,
      nextRenewalAt: renewal.toISOString(),
    });
    expect(midCycleAdditionQuote(3, 2, renewal)).toEqual({
      immediateChargePaise: 2 * ADDITIONAL_SITE_MONTHLY_PAISE,
      nextMonthlyTotalPaise: monthlyCompanyTotalPaise(5),
      nextRenewalAt: renewal.toISOString(),
    });
  });

  it("rejects impossible or unsafe counts and missing renewal dates", () => {
    expect(() => monthlyCompanyTotalPaise(-1)).toThrow();
    expect(() => monthlyCompanyTotalPaise(1.5)).toThrow();
    expect(() => monthlyCompanyTotalPaise(Number.MAX_SAFE_INTEGER)).toThrow();
    expect(() => midCycleAdditionQuote(0, 1, new Date(Date.now() + 10000))).toThrow();
    expect(() => midCycleAdditionQuote(1, 0, new Date(Date.now() + 10000))).toThrow();
    expect(() => midCycleAdditionQuote(1, 1, new Date(Date.now() - 10000))).toThrow();
  });
});
