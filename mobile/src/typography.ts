import { Platform, StyleSheet } from "react-native";

// The website uses the installed system face. Keep Android's implicit family
// so React Native can request 500 and 600 through Typeface's numeric weights.
const system = Platform.OS === "ios" ? { fontFamily: "System" } : {};

export const font = StyleSheet.create({
  regular: { ...system, fontWeight: "400" },
  medium: { ...system, fontWeight: "500" },
  semibold: { ...system, fontWeight: "600" },
  bold: { ...system, fontWeight: "700" },
  tabular: { fontVariant: ["tabular-nums"] },
});
