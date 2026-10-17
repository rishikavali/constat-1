import type { SiteBillingDisplay } from "@/lib/site-billing-display";
import { Badge } from "./ui";

export function SiteStatusBadge({ display }: { display: SiteBillingDisplay }) {
  const label = display.label;
  const className = label === "Active" ? "site-status-active"
    : /^(Expired|Payment restricted|Deletion pending)/.test(label) ? "badge-red"
    : label !== "Completed — read-only" && display.attention ? "badge-amber" : undefined;
  return <Badge className={className}>{label}</Badge>;
}

export function SiteBillingSummary({ display }: { display: SiteBillingDisplay }) {
  return <div className="site-subscription-summary" role="status">
    <p className="site-subscription-status">{display.label}</p>
    <p className="muted">{display.detail}</p>
  </div>;
}
