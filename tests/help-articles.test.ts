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

  it("directs metric configuration through Settings without a Help shortcut", () => {
    expect(helpArticles.flatMap((article) => article.links).some((link) => link.href === "/custom-tracking")).toBe(false);
    expect(helpArticles.find((article) => article.slug === "configure-metrics")?.steps[0]).toContain("Settings → Tracking setup");
  });

  it("explains registered cloud records and the limits of local demo backups", () => {
    const article = helpArticles.find((item) => item.slug === "about-your-data");
    expect(article?.title).toBe("About your data");
    expect(article?.steps.join(" ")).toMatch(/cloud for each site/);
    expect(article?.steps.join(" ")).toMatch(/not complete exports/);
    expect(article?.steps.join(" ")).toMatch(/not automatically uploaded/);
    expect(searchHelpArticles("browser-local")).toContain(article);
    expect(article?.links.some((link) => link.href === "/data")).toBe(false);
  });
});
