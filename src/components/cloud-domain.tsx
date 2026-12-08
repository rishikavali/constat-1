"use client";

import type { CloudDomain } from "@/lib/supabase/operations";
import { useStore } from "./store";
import { Button } from "./ui";

const labels: Record<CloudDomain, string> = {
  machinery: "Machinery",
  workforce: "Workforce",
  customTracking: "Custom Tracking",
  materials: "Materials",
  costs: "Costs",
  issues: "Site issues",
};

export function CloudDomainGate({
  domains,
  children,
  showFeedback = true,
}: {
  domains: CloudDomain[];
  children: React.ReactNode;
  showFeedback?: boolean;
}) {
  const { mode, selection, cloudDomains, refreshCloudDomain } = useStore();
  if (mode !== "supabase") return children;
  const scoped = domains.map((domain) => ({
    domain,
    state: cloudDomains[domain],
    ready:
      cloudDomains[domain].organizationId === selection.companyId &&
      cloudDomains[domain].projectId === selection.projectId,
  }));
  const failed = scoped.find(({ ready, state }) => ready && state.error);
  if (failed)
    return showFeedback ? (
      <div className="panel empty" role="alert">
        <h3>{labels[failed.domain]} could not be loaded</h3>
        <p>{failed.state.error}</p>
        <Button
          type="button"
          variant="secondary"
          onClick={() => refreshCloudDomain(failed.domain)}
        >
          Try again
        </Button>
      </div>
    ) : null;
  const pending = scoped.find(({ ready, state }) => !ready || state.loading);
  if (pending)
    return showFeedback ? (
      <div className="panel loading" role="status" aria-live="polite">
        <p>Loading {labels[pending.domain].toLowerCase()}…</p>
      </div>
    ) : null;
  return children;
}
