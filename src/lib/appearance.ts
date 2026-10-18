export type Appearance = "light" | "dark";

export const APPEARANCE_STORAGE_KEY = "constat.appearance.v1";
export const APPEARANCE_CHANGE_EVENT = "constat:appearance-change";

export function normalizeAppearance(value: string | null): Appearance {
  return value === "dark" ? "dark" : "light";
}

export function readAppearance(): Appearance {
  if (typeof window === "undefined") return "light";
  try {
    return normalizeAppearance(window.localStorage.getItem(APPEARANCE_STORAGE_KEY));
  } catch {
    return "light";
  }
}

export function applyAppearance(appearance: Appearance): void {
  document.documentElement.dataset.appearance = appearance;
  document.documentElement.dataset.theme = appearance;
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
export const appearanceBootstrap = `(function(){var a="light";try{if(localStorage.getItem("${APPEARANCE_STORAGE_KEY}")==="dark")a="dark"}catch(e){}document.documentElement.dataset.appearance=a;document.documentElement.dataset.theme=a})()`;
