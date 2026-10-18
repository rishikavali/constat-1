import { describe, expect, it } from "vitest";
import { helpArticles, searchHelpArticles } from "../src/lib/help-articles";

describe("Help knowledge base", () => {
  it("has unique stable article paths and actual internal links", () => {
    expect(new Set(helpArticles.map((article) => article.slug)).size).toBe(helpArticles.length);
    for (const article of helpArticles) {
      expect(article.slug).toMatch(/^[a-z0-9-]+$/);
      expect(article.steps.length).toBeGreaterThan(1);
      expect(article.links.every((link) => link.href.startsWith("/") && !link.href.startsWith("//"))).toBe(true);
    }
  });

  it("finds body text and filters by category", () => {
    expect(searchHelpArticles("yesterday").some((article) => article.slug === "record-editing-window")).toBe(true);
    expect(searchHelpArticles("PAYMENT", "Sites and billing").length).toBeGreaterThan(0);
    expect(searchHelpArticles("PAYMENT", "Daily tracking")).toHaveLength(0);
    expect(searchHelpArticles("something impossible")).toHaveLength(0);
  });
});
