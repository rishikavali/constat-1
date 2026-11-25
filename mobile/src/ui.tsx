import { createContext, useContext, type ReactNode } from "react";
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View,
  type ScrollViewProps,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export const palettes = {
  light: {
    background: "#f2f2f2", surface: "#fff", text: "#151515", muted: "#55585d", line: "#d8d8d8",
    soft: "#eeeeee", action: "#151515", actionText: "#fff", error: "#882525", backdrop: "#0007",
  },
  dark: {
    background: "#151515", surface: "#1f1f1f", text: "#f4f4f4", muted: "#bfbfbf", line: "#424242",
    soft: "#303030", action: "#f4f4f4", actionText: "#151515", error: "#ffb5b5", backdrop: "#0009",
  },
};

export type Palette = typeof palettes.light;
export const Theme = createContext<Palette>(palettes.light);
export const useTheme = () => useContext(Theme);

export const ui = StyleSheet.create({
  fill: { flex: 1 },
  body: { padding: 16, gap: 14, flexGrow: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  stack: { gap: 8 },
  title: { fontSize: 24, lineHeight: 30, fontWeight: "600" },
  heading: { fontSize: 17, lineHeight: 23, fontWeight: "600" },
  label: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  copy: { fontSize: 14, lineHeight: 21 },
  small: { fontSize: 12, lineHeight: 17 },
  input: { borderWidth: 1, borderRadius: 8, minHeight: 46, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  touch: {
    borderWidth: 1, borderRadius: 8, minHeight: 44, minWidth: 44, justifyContent: "center", alignItems: "center",
    paddingVertical: 9, paddingHorizontal: 11,
  },
  centered: { flex: 1, justifyContent: "center", alignItems: "center", gap: 10, padding: 16 },
});

export function Copy({ children, tone = "normal", small = false }: {
  children: ReactNode; tone?: "normal" | "muted" | "error"; small?: boolean;
}) {
  const color = useTheme();
  return <Text style={[small ? ui.small : ui.copy, { color: tone === "muted" ? color.muted : tone === "error" ? color.error : color.text }]}>
    {children}
  </Text>;
}

export function Title({ children, small = false }: { children: ReactNode; small?: boolean }) {
  const color = useTheme();
  return <Text accessibilityRole="header" style={[small ? ui.heading : ui.title, { color: color.text }]}>{children}</Text>;
}

export function Card({ children }: { children: ReactNode }) {
  const color = useTheme();
  return <View style={[ui.card, { backgroundColor: color.surface, borderColor: color.line }]}>{children}</View>;
}

export function Button({ label, onPress, kind = "secondary", disabled = false, selected, accessibilityLabel, flex = false }: {
  label: string; onPress: () => void; kind?: "primary" | "secondary" | "text"; disabled?: boolean;
  selected?: boolean; accessibilityLabel?: string; flex?: boolean;
}) {
  const color = useTheme();
  const filled = kind === "primary" || selected;
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel}
    accessibilityState={{ disabled, selected }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [ui.touch, flex && ui.fill, {
      backgroundColor: filled ? color.action : pressed ? color.soft : "transparent",
      borderColor: filled ? color.action : kind === "text" ? "transparent" : color.line,
      opacity: disabled ? 0.45 : pressed ? 0.78 : 1,
    }]}>
    <Text style={[ui.label, { color: filled ? color.actionText : color.text, textAlign: "center" }]}>{label}</Text>
  </Pressable>;
}

export function Loading({ label }: { label: string }) {
  const color = useTheme();
  return <View style={ui.centered} accessibilityLiveRegion="polite"><ActivityIndicator color={color.text} />
    <Copy tone="muted">{label}</Copy></View>;
}

export function Failure({ message, retry }: { message: string; retry: () => void }) {
  return <View style={ui.centered} accessibilityLiveRegion="polite"><Copy tone="error">{message}</Copy>
    <Button label="Try again" onPress={retry} /></View>;
}

export function Page({ children, footer, ...scrollProps }: ScrollViewProps & { children: ReactNode; footer?: ReactNode }) {
  return <KeyboardAvoidingView style={ui.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <ScrollView {...scrollProps} style={ui.fill} contentContainerStyle={[ui.body, scrollProps.contentContainerStyle]}
      keyboardShouldPersistTaps="handled">{children}</ScrollView>
    {footer}
  </KeyboardAvoidingView>;
}

export function Sheet({ title, close, children, avoidKeyboard }: {
  title: string; close: () => void; children: ReactNode; avoidKeyboard?: boolean;
}) {
  const color = useTheme();
  const content = <View accessibilityViewIsModal style={{ backgroundColor: color.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16,
        padding: 16, gap: 8, maxHeight: "80%" }}>
        <View style={ui.between}><Title small>{title}</Title><Button label="Close" kind="text" onPress={close} /></View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>{children}</ScrollView>
      </View>;
  return <Modal animationType="fade" transparent onRequestClose={close}>
    <SafeAreaView style={[ui.fill, { backgroundColor: color.backdrop, justifyContent: "flex-end" }]}>
      {avoidKeyboard ? <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={[ui.fill, { justifyContent: "flex-end" }]}>{content}</KeyboardAvoidingView> : content}
    </SafeAreaView>
  </Modal>;
}
