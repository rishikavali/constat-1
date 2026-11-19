export type Appearance = "light" | "dark";

export const APPEARANCE_STORAGE_KEY = "constat.appearance.v1";
export const APPEARANCE_CHANGE_EVENT = "constat:appearance-change";

// Only routes rendered by the authenticated workspace layout may use Dark.
// Public, recovery, payment, and onboarding routes always start in Light.
const workspaceRouteRoots = [
  "dashboard", "my-sites", "profile", "help", "users", "data",
  "custom-tracking", "tracking-groups", "work-activities", "diesel", "machinery", "daily-machinery-usage",
  "employees", "non-technical-employees", "attendance", "labour", "materials",
  "inventory", "steel", "cement", "fine-aggregate", "coarse-aggregate",
  "concrete", "stores", "work", "work-log", "daily-work-notes", "accounts", "issues",
] as const;

export function isWorkspacePath(pathname: string): boolean {
  const root = pathname.split("/")[1];
  return workspaceRouteRoots.some((route) => route === root);
}

export function appearanceForPath(pathname: string, preference: Appearance): Appearance {
  return isWorkspacePath(pathname) ? preference : "light";
}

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

export function applyAppearance(appearance: Appearance, pathname = window.location.pathname): void {
  const active = appearanceForPath(pathname, appearance);
  document.documentElement.dataset.appearance = active;
  document.documentElement.dataset.theme = active;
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

// Runs in <head> before themed content or native controls can paint.
export const appearanceBootstrap = `(function(){var a="light";var root=location.pathname.split("/")[1];if(${JSON.stringify(workspaceRouteRoots)}.includes(root)){try{if(localStorage.getItem("${APPEARANCE_STORAGE_KEY}")==="dark")a="dark"}catch(e){}}document.documentElement.dataset.appearance=a;document.documentElement.dataset.theme=a})()`;
