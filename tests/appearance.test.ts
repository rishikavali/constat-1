import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  APPEARANCE_STORAGE_KEY,
  appearanceBootstrap,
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
    "sets the first-paint theme for stored value %s without reading device appearance",
    (stored, theme) => {
      const document = { documentElement: { dataset: {} as Record<string, string> } };
      runInNewContext(appearanceBootstrap, {
        document,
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
      localStorage: { getItem: () => { throw new Error("blocked"); } },
    });
    expect(document.documentElement.dataset).toEqual({ appearance: "light", theme: "light" });
  });
});
