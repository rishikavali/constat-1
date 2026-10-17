import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SiteStatusBadge } from "../src/components/site-billing-summary";
import type { SiteBillingDisplay } from "../src/lib/site-billing-display";

const display = (label: string, attention = false): SiteBillingDisplay => ({
  label,
  detail: "Next payment 16 Nov 2026, 12:00 am IST.",
  action: "Manage subscription",
  attention,
  refreshUseful: false,
});

describe("My Sites status badge", () => {
  it("shows the resolved Active label once with the dedicated green style and no payment date", () => {
    const html = renderToStaticMarkup(createElement(SiteStatusBadge, { display: display("Active") }));
    expect(html).toContain("site-status-active");
    expect(html.match(/Active/g)).toHaveLength(1);
    expect(html).not.toContain("Next payment");
  });

  it.each([
    ["Completed — read-only", false, null],
    ["Expired — read-only", true, "badge-red"],
    ["Payment restricted — read-only", true, "badge-red"],
    ["Payment pending — read-only", true, "badge-amber"],
  ] as const)("keeps %s distinct from Active", (label, attention, expectedClass) => {
    const html = renderToStaticMarkup(createElement(SiteStatusBadge, { display: display(label, attention) }));
    expect(html).toContain(label);
    expect(html).not.toContain("site-status-active");
    if (expectedClass) expect(html).toContain(expectedClass);
    else expect(html).not.toMatch(/badge-(green|amber|red)/);
  });
});
