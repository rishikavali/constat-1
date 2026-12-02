import { Alert, Linking } from "react-native";
import staging from "../staging.json";
import { apiUrl } from "./client";

export function stagingWebsiteUrl(path?: string) {
  if (!path?.startsWith("/") || apiUrl !== staging.apiUrl) return;
  const url = new URL(path, staging.websiteOrigin);
  if (url.origin === staging.websiteOrigin) return url.href;
}

export function openWebsite(url: string) {
  void Linking.openURL(url).catch(() => Alert.alert("Couldn’t open the website", "Try again or open ConStat in your browser."));
}
