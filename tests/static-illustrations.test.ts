import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmptyIllustration, type EmptyIllustrationKind } from "@/components/empty-illustration";
import { HeroGraphic } from "@/components/hero-graphic";

describe("static decorative artwork", () => {
  it.each<EmptyIllustrationKind>(["sites", "work", "employees", "materials", "machinery", "records", "attendance"])(
    "renders the %s empty state without a playback surface or control",
    (kind) => {
      const markup = renderToStaticMarkup(createElement(EmptyIllustration, { kind }));
      expect(markup).toContain('<svg class="empty-illustration"');
      expect(markup).not.toMatch(/<canvas|<button|data-motion=/);
    },
  );

  it("renders one existing hero photograph", () => {
    const markup = renderToStaticMarkup(createElement(HeroGraphic, { priority: true }));
    expect(markup.match(/<img\b/g)).toHaveLength(1);
    expect(markup).toContain("constat-hero-building.png");
  });
});
