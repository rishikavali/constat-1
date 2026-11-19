import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  APPEARANCE_STORAGE_KEY,
  appearanceForPath,
  appearanceBootstrap,
  isWorkspacePath,
  normalizeAppearance,
} from "../src/lib/appearance";

describe("appearance preference", () => {
  it("defaults to Light, including invalid and legacy System preferences", () => {
    expect(normalizeAppearance(null)).toBe("light");
    expect(normalizeAppearance("invalid")).toBe("light");
    expect(normalizeAppearance("system")).toBe("light");
    expect(normalizeAppearance("light")).toBe("light");
    expect(normalizeAppearance("dark")).toBe("dark");
  });

  it.each([
    [null, "light"],
    ["system", "light"],
    ["unexpected", "light"],
    ["light", "light"],
    ["dark", "dark"],
  ] as const)(
    "sets the workspace first-paint theme for stored value %s without reading device appearance",
    (stored, theme) => {
      const document = { documentElement: { dataset: {} as Record<string, string> } };
      runInNewContext(appearanceBootstrap, {
        document,
        location: { pathname: "/dashboard" },
        localStorage: { getItem: (key: string) => key === APPEARANCE_STORAGE_KEY ? stored : null },
        matchMedia: () => { throw new Error("Device appearance must not be read"); },
      });
      expect(document.documentElement.dataset).toEqual({ appearance: theme, theme });
    },
  );

  it("renders Light when storage is inaccessible", () => {
    const document = { documentElement: { dataset: {} as Record<string, string> } };
    runInNewContext(appearanceBootstrap, {
      document,
      location: { pathname: "/my-sites" },
      localStorage: { getItem: () => { throw new Error("blocked"); } },
    });
    expect(document.documentElement.dataset).toEqual({ appearance: "light", theme: "light" });
  });

  it.each([
    "/", "/pricing", "/demo-login", "/login", "/signup", "/signup/employee", "/signup/paid",
    "/forgot-password", "/reset-password", "/onboarding/company",
    "/subscribe", "/buy/payment", "/account-status", "/policies/privacy",
  ])("keeps public route %s Light before paint without reading the saved Dark preference", (pathname) => {
    expect(isWorkspacePath(pathname)).toBe(false);
    expect(appearanceForPath(pathname, "dark")).toBe("light");
    const document = { documentElement: { dataset: {} as Record<string, string> } };
    runInNewContext(appearanceBootstrap, {
      document,
      location: { pathname },
      localStorage: { getItem: () => { throw new Error("Public routes must not read the workspace preference"); } },
    });
    expect(document.documentElement.dataset).toEqual({ appearance: "light", theme: "light" });
  });

  it.each(["/dashboard", "/my-sites", "/help/adding-sites", "/tracking-groups/example", "/custom-tracking/example", "/work-log", "/daily-work-notes", "/daily-machinery-usage"])(
    "restores explicit Dark on workspace route %s",
    (pathname) => {
      expect(isWorkspacePath(pathname)).toBe(true);
      expect(appearanceForPath(pathname, "dark")).toBe("dark");
      const document = { documentElement: { dataset: {} as Record<string, string> } };
      runInNewContext(appearanceBootstrap, {
        document,
        location: { pathname },
        localStorage: { getItem: () => "dark" },
      });
      expect(document.documentElement.dataset).toEqual({ appearance: "dark", theme: "dark" });
    },
  );
});
