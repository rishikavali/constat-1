import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LandingProductPreview, workflowStage } from "../src/components/landing-product-preview";

describe("landing sample workflow", () => {
  it("updates only after the simulated entry reaches the dashboard step", () => {
    expect(workflowStage(0)).toBe("ready");
    expect(workflowStage(1100)).toBe("recording");
    expect(workflowStage(2499)).toBe("recording");
    expect(workflowStage(2500)).toBe("updated");
    expect(workflowStage(3800)).toBe("review");
  });

  it("prerenders an idle preview clearly marked as sample data", () => {
    const html = renderToStaticMarkup(createElement(LandingProductPreview));
    expect(html).toContain("See your site at a glance.");
    expect(html).toContain("SAMPLE DATA");
    expect(html).toContain("Work activities</span>");
    expect(html).toContain("Watch the workflow");
    expect(html).toContain("A short demonstration using sample data.");
    expect(html).not.toContain("dashboard now shows 9");
  });
});
