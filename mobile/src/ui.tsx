import { createContext, useContext, useState, type ComponentRef, type ReactNode, type Ref } from "react";
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type ScrollViewProps, type StyleProp, type ViewStyle,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Search, X, type LucideIcon } from "lucide-react-native";

// React Native counterparts to the responsive workspace tokens in src/app/theme.css.
export const palettes = {
  light: {
    mode: "light",
    background: "#ffffff", pale: "#f2f2f2", surface: "#ffffff", text: "#111214", muted: "#5f6269",
    subtle: "#737780", line: "#e4e5e8", frame: "#d3d5da", soft: "#f7f7f8", hover: "#f0f1f2",
    action: "#111214", actionText: "#ffffff", selected: "#000000", selectedText: "#ffffff", selectedBorder: "transparent",
    focus: "#525760", error: "#a33232", backdrop: "#0007",
    active: { text: "#145b32", background: "#e5f5e9", border: "#75bd8b", dot: "#19834a" },
    overdue: { text: "#846319", background: "#fff8e5", border: "#e6d4a3" },
  },
  dark: {
    mode: "dark",
    background: "#000000", pale: "#0b0c0e", surface: "#151618", text: "#f3f4f5", muted: "#adb0b7",
    subtle: "#92969e", line: "#2a2c30", frame: "#3a3d43", soft: "#0b0c0e", hover: "#222326",
    action: "#f6f6f6", actionText: "#0a0b0c", selected: "#2a2b2e", selectedText: "#f6f7f8", selectedBorder: "#52555c",
    focus: "#d9e1f0", error: "#ffaaaa", backdrop: "#0009",
    active: { text: "#7ce0a0", background: "#0e281b", border: "#286b45", dot: "#73d997" },
    overdue: { text: "#e8c985", background: "#322814", border: "#7a6030" },
  },
};

export type Palette = typeof palettes.light;
export const Theme = createContext<Palette>(palettes.light);
export const useTheme = () => useContext(Theme);

export const ui = StyleSheet.create({
  fill: { flex: 1 },
  body: { padding: 16, gap: 16, flexGrow: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  stack: { gap: 6 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: "700", letterSpacing: -0.7 },
  heading: { fontSize: 17, lineHeight: 23, fontWeight: "700", letterSpacing: -0.25 },
  label: { fontSize: 13, lineHeight: 19, fontWeight: "600" },
  copy: { fontSize: 13, lineHeight: 20 },
  small: { fontSize: 12, lineHeight: 17 },
  input: { borderWidth: 1, borderRadius: 7, minHeight: 44, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14, lineHeight: 20 },
  card: { borderWidth: 1, borderRadius: 10, padding: 12, gap: 10 },
  touch: {
    borderWidth: 1, borderRadius: 7, minHeight: 44, minWidth: 44,
    flexDirection: "row", gap: 7, justifyContent: "center", alignItems: "center",
    paddingVertical: 7, paddingHorizontal: 10,
  },
  centered: { justifyContent: "center", alignItems: "center", gap: 10, padding: 16 },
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

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const color = useTheme();
  return <View style={[ui.card, { backgroundColor: color.surface, borderColor: color.frame }, style]}>{children}</View>;
}

export function Button({
  label, onPress, kind = "secondary", disabled = false, selected, accessibilityLabel, flex = false,
  icon: Icon, trailingIcon: TrailingIcon, leading = false, subdued = false, compact = false, testID, ref, invalid,
}: {
  label?: string; onPress: () => void; kind?: "primary" | "secondary" | "text"; disabled?: boolean;
  selected?: boolean; accessibilityLabel?: string; flex?: boolean; icon?: LucideIcon; trailingIcon?: LucideIcon;
  leading?: boolean; subdued?: boolean; compact?: boolean; testID?: string; ref?: Ref<ComponentRef<typeof View>>; invalid?: boolean;
}) {
  const color = useTheme();
  const [focused, setFocused] = useState(false);
  const filled = kind === "primary" || selected;
  const ink = filled ? color.actionText : subdued ? color.muted : color.text;
  return <Pressable ref={ref} testID={testID} accessibilityRole="button" accessibilityLabel={accessibilityLabel}
    accessibilityState={{ disabled, selected }} disabled={disabled} onPress={onPress}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    style={({ pressed }) => [ui.touch, flex && ui.fill, {
      justifyContent: leading ? "flex-start" : "center",
      paddingHorizontal: !label || (leading && kind === "text") ? 0 : compact ? 6 : 10,
      gap: compact ? 5 : 7,
      backgroundColor: filled ? color.action : pressed ? color.hover : kind === "text" ? "transparent" : color.surface,
      borderColor: invalid ? color.error : focused ? color.focus : filled ? color.action : kind === "text" ? "transparent" : color.frame,
      opacity: disabled ? 0.52 : pressed && filled ? 0.82 : 1,
    }]}>
    {Icon && <Icon size={label ? 16 : 18} strokeWidth={2} color={ink} />}
    {label !== undefined && <Text style={[ui.label, {
      color: ink, flexShrink: 1, flexGrow: leading && TrailingIcon ? 1 : 0,
      textAlign: leading ? "left" : "center", fontWeight: leading ? "400" : "600",
    }]}>{label}</Text>}
    {TrailingIcon && <TrailingIcon size={15} strokeWidth={2} color={ink} />}
  </Pressable>;
}

export function SearchInput({ value, change, placeholder, label, testID }: {
  value: string; change: (value: string) => void; placeholder: string; label?: string; testID?: string;
}) {
  const color = useTheme();
  const [focused, setFocused] = useState(false);
  return <View style={[ui.row, {
    minWidth: 0, minHeight: 44, borderWidth: 1, borderRadius: 7, paddingLeft: 10,
    borderColor: focused ? color.focus : color.line, backgroundColor: color.surface,
  }]}>
    <Search size={16} color={color.subtle} />
    <TextInput testID={testID} accessibilityLabel={label ?? placeholder} value={value} onChangeText={change} placeholder={placeholder}
      autoCapitalize="none" autoCorrect={false} placeholderTextColor={color.subtle} returnKeyType="search"
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={{ flex: 1, minWidth: 0, minHeight: 42, paddingRight: value ? 0 : 10, paddingVertical: 8,
        fontSize: 14, lineHeight: 20, color: color.text }} />
    {!!value && <Button icon={X} kind="text" subdued accessibilityLabel="Clear search" onPress={() => change("")} />}
  </View>;
}

export function FieldLabel({ children, required }: { children: ReactNode; required?: boolean }) {
  const color = useTheme();
  return <Text style={[ui.label, { color: color.text }]}>{children}{required && <Text style={{ color: color.subtle }}> *</Text>}</Text>;
}

export function FormActions({ cancel, save, saveAnother, label, busy, disabled, feedback }: {
  cancel: () => void; save: () => void; saveAnother?: () => void;
  label: string; busy?: boolean; disabled?: boolean; feedback?: ReactNode;
}) {
  const color = useTheme();
  return <View style={{
    backgroundColor: color.surface, borderTopWidth: 1, borderTopColor: color.line, gap: 6,
    paddingHorizontal: 16, paddingVertical: 10,
  }}>
    {feedback && <View accessibilityLiveRegion="polite">{feedback}</View>}
    <View style={[ui.row, { justifyContent: "flex-end" }]}>
      <Button testID="entry-cancel" label="Cancel" onPress={cancel} disabled={busy} compact={!!saveAnother} />
      {saveAnother && <View style={{ flexShrink: 1 }}>
        <Button testID="entry-submit-another" label="Save and add another" kind="text" subdued compact
          onPress={saveAnother} disabled={busy || disabled} />
      </View>}
      <Button testID="entry-submit" label={busy ? "Saving…" : label} kind="primary" onPress={save}
        disabled={busy || disabled} compact={!!saveAnother} />
    </View>
  </View>;
}

export function Notice({ children }: { children: ReactNode }) {
  const color = useTheme();
  return <View style={[ui.card, { borderRadius: 7, backgroundColor: color.soft, borderColor: color.line }]} accessibilityLiveRegion="polite">
    <Copy tone="muted">{children}</Copy>
  </View>;
}

export function Loading({ label }: { label: string }) {
  const color = useTheme();
  return <View style={ui.centered} accessibilityLiveRegion="polite"><ActivityIndicator color={color.text} />
    <Copy tone="muted">{label}</Copy></View>;
}

export function Failure({ message, retry }: { message: string; retry: () => void }) {
  return <View style={[ui.centered, { alignItems: "flex-start" }]} accessibilityLiveRegion="polite">
    <Copy tone="error">{message}</Copy><Button label="Try again" onPress={retry} />
  </View>;
}

export function Page({ children, footer, pale = false, scrollRef, ...scrollProps }: ScrollViewProps & {
  children: ReactNode; footer?: ReactNode; pale?: boolean; scrollRef?: Ref<ComponentRef<typeof ScrollView>>;
}) {
  const color = useTheme();
  const { top } = useSafeAreaInsets();
  return <KeyboardAvoidingView style={[ui.fill, { backgroundColor: pale ? color.pale : color.background }]}
    behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={top}>
    <ScrollView {...scrollProps} ref={scrollRef} style={ui.fill} contentContainerStyle={[ui.body, scrollProps.contentContainerStyle]}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">{children}</ScrollView>
    {footer}
  </KeyboardAvoidingView>;
}

export function Sheet({ title, close, children, avoidKeyboard }: {
  title: string; close: () => void; children: ReactNode; avoidKeyboard?: boolean;
}) {
  const color = useTheme();
  const content = <View accessibilityViewIsModal style={{
    backgroundColor: color.surface, borderTopLeftRadius: 14, borderTopRightRadius: 14, padding: 16, gap: 10, maxHeight: "82%",
  }}>
    <View style={ui.between}>
      <View style={{ flex: 1 }}><Title small>{title}</Title></View>
      <Button testID="sheet-close" icon={X} kind="text" accessibilityLabel="Close" onPress={close} />
    </View>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>{children}</ScrollView>
  </View>;
  return <Modal animationType="fade" transparent onRequestClose={close}>
    <SafeAreaView style={[ui.fill, { backgroundColor: color.backdrop, justifyContent: "flex-end" }]}>
      {avoidKeyboard ? <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={[ui.fill, { justifyContent: "flex-end" }]}>{content}</KeyboardAvoidingView> : content}
    </SafeAreaView>
  </Modal>;
}
