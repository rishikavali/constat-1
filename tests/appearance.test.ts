import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  APPEARANCE_STORAGE_KEY,
  appearanceBootstrap,
  normalizeAppearance,
  resolveAppearance,
} from "../src/lib/appearance";

describe("appearance preference", () => {
  it("defaults to System and respects explicit preferences", () => {
    expect(normalizeAppearance(null)).toBe("system");
    expect(normalizeAppearance("invalid")).toBe("system");
    expect(normalizeAppearance("light")).toBe("light");
    expect(normalizeAppearance("dark")).toBe("dark");
    expect(resolveAppearance("system", true)).toBe("dark");
    expect(resolveAppearance("system", false)).toBe("light");
    expect(resolveAppearance("light", true)).toBe("light");
    expect(resolveAppearance("dark", false)).toBe("dark");
  });

  it.each([
    [null, false, "system", "light"],
    [null, true, "system", "dark"],
    ["light", true, "light", "light"],
    ["dark", false, "dark", "dark"],
    ["unexpected", true, "system", "dark"],
  ] as const)(
    "sets the first-paint theme for stored value %s and device dark %s",
    (stored, systemDark, appearance, theme) => {
      const document = { documentElement: { dataset: {} as Record<string, string> } };
      runInNewContext(appearanceBootstrap, {
        document,
        localStorage: { getItem: (key: string) => key === APPEARANCE_STORAGE_KEY ? stored : null },
        matchMedia: () => ({ matches: systemDark }),
      });
      expect(document.documentElement.dataset).toEqual({ appearance, theme });
    },
  );

  it("renders with System when storage is inaccessible", () => {
    const document = { documentElement: { dataset: {} as Record<string, string> } };
    runInNewContext(appearanceBootstrap, {
      document,
      localStorage: { getItem: () => { throw new Error("blocked"); } },
      matchMedia: () => ({ matches: true }),
    });
    expect(document.documentElement.dataset).toEqual({ appearance: "system", theme: "dark" });
  });
});
