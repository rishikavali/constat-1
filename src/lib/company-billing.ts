// Product pricing only. Payment authorization and site activation are separate
// server-verified workflows; this module cannot grant access.
export const FIRST_SITE_MONTHLY_PAISE = 299900;
export const ADDITIONAL_SITE_MONTHLY_PAISE = 259900;

function siteCount(value: number, name: string) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative whole number.`);
  }
  return value;
}

function safePaise(value: number) {
  if (!Number.isSafeInteger(value)) {
    throw new Error("The billing total exceeds the supported integer range.");
  }
  return value;
}

export function monthlyCompanyTotalPaise(paidSiteCount: number) {
  const count = siteCount(paidSiteCount, "Paid site count");
  return count === 0
    ? 0
    : safePaise(FIRST_SITE_MONTHLY_PAISE +
        (count - 1) * ADDITIONAL_SITE_MONTHLY_PAISE);
}

export function midCycleAdditionQuote(
  currentPaidSiteCount: number,
  addedSiteCount: number,
  nextRenewalAt: Date,
) {
  const current = siteCount(currentPaidSiteCount, "Current paid site count");
  const added = siteCount(addedSiteCount, "Added site count");
  if (current < 1 || added < 1) {
    throw new Error("A mid-cycle addition requires an active company subscription and at least one new site.");
  }
  if (!Number.isFinite(nextRenewalAt.getTime()) || nextRenewalAt.getTime() <= Date.now()) {
    throw new Error("A future shared renewal date is required.");
  }
  return {
    immediateChargePaise: safePaise(added * ADDITIONAL_SITE_MONTHLY_PAISE),
    nextMonthlyTotalPaise: monthlyCompanyTotalPaise(current + added),
    nextRenewalAt: nextRenewalAt.toISOString(),
  };
}
