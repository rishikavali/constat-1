export type Appearance = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const APPEARANCE_STORAGE_KEY = "constat.appearance.v1";
export const APPEARANCE_CHANGE_EVENT = "constat:appearance-change";

export function normalizeAppearance(value: string | null): Appearance {
  return value === "light" || value === "dark" ? value : "system";
}

export function resolveAppearance(
  appearance: Appearance,
  systemDark: boolean,
): ResolvedTheme {
  return appearance === "system" ? (systemDark ? "dark" : "light") : appearance;
}

export function readAppearance(): Appearance {
  if (typeof window === "undefined") return "system";
  try {
    return normalizeAppearance(window.localStorage.getItem(APPEARANCE_STORAGE_KEY));
  } catch {
    return "system";
  }
}

export function applyAppearance(appearance: Appearance): void {
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.appearance = appearance;
  document.documentElement.dataset.theme = resolveAppearance(appearance, systemDark);
}

export function saveAppearance(appearance: Appearance): void {
  try {
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, appearance);
  } catch {
    // The current page can still honour the selected appearance when storage is blocked.
  }
  applyAppearance(appearance);
  window.dispatchEvent(new Event(APPEARANCE_CHANGE_EVENT));
}

// Runs in <head> while the document is parsed, before any themed content paints.
export const appearanceBootstrap = `(function(){var a="system";try{var v=localStorage.getItem("${APPEARANCE_STORAGE_KEY}");if(v==="light"||v==="dark")a=v}catch(e){}var d=matchMedia("(prefers-color-scheme: dark)").matches;document.documentElement.dataset.appearance=a;document.documentElement.dataset.theme=a==="system"?(d?"dark":"light"):a})()`;
