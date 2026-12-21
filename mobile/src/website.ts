import { Alert, Linking } from "react-native";
import staging from "../staging.json";
import { apiUrl } from "./client";

export function stagingWebsiteUrl(path?: string) {
  if (!path?.startsWith("/") || apiUrl !== staging.apiUrl) return;
  const origin = process.env.EXPO_PUBLIC_CONSTAT_WEBSITE_ORIGIN?.trim().replace(/\/+$/, "");
  if (!origin?.startsWith("https://") || path.startsWith("//") || path.includes("\\")) return;
  try {
    const url = new URL(path, origin);
    if (url.origin === origin && !url.username && !url.password) return url.href;
  } catch {
    // Leave optional website actions hidden for invalid staging configuration.
    return;
  }
}

export function openWebsite(url: string) {
  void Linking.openURL(url).catch(() => Alert.alert("Couldn’t open the website", "Try again or open ConStat in your browser."));
}
