import type { SiteBillingDisplay } from "@/lib/site-billing-display";

export function SiteBillingSummary({ display }: { display: SiteBillingDisplay }) {
  return <div className="site-subscription-summary" role="status">
    <p className="site-subscription-status">{display.label}</p>
    <p className="muted">{display.detail}</p>
  </div>;
}
