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

  it("renders the six construction hero images with the first image active", () => {
    const markup = renderToStaticMarkup(createElement(HeroGraphic, { priority: true }));
    expect(markup.match(/<img\b/g)).toHaveLength(6);
    expect(markup.match(/hero-rotation-image is-active/g)).toHaveLength(1);
    const sequence = ["building", "road", "bridge", "canal", "box-drain", "railway"];
    const positions = sequence.map((name) => markup.indexOf(`constat-hero-${name}.png`));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });
});
