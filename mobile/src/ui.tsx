import { createContext, useContext, useState, type ComponentRef, type ReactNode, type Ref } from "react";
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type ScrollViewProps, type StyleProp, type ViewStyle,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Search, X, type LucideIcon } from "lucide-react-native";

export const palettes = {
  light: {
    mode: "light",
    background: "#ffffff", pale: "#efefef", surface: "#ffffff", text: "#111214", muted: "#55565a",
    subtle: "#696b71", line: "#e2e2e4", frame: "#cbcccf", soft: "#f6f6f6", hover: "#f0f0f0",
    action: "#111214", actionText: "#ffffff", selected: "#000000", selectedText: "#ffffff", selectedBorder: "transparent",
    focus: "#525760", error: "#a33232", backdrop: "#0007",
    active: { text: "#145b32", background: "#e5f5e9", border: "#75bd8b", dot: "#19834a" },
    absent: { text: "#a41f29", background: "#fce5e7", border: "#d78c93" },
    overdue: { text: "#846319", background: "#fff8e5", border: "#e6d4a3" },
  },
  dark: {
    mode: "dark",
    background: "#151515", pale: "#262626", surface: "#202020", text: "#f5f5f5", muted: "#c4c4c4",
    subtle: "#a7a7a7", line: "#373737", frame: "#555555", soft: "#252525", hover: "#303030",
    action: "#f6f6f6", actionText: "#151515", selected: "#2a2a2a", selectedText: "#f6f6f6", selectedBorder: "#565656",
    focus: "#eeeeee", error: "#ffaaaa", backdrop: "#0009",
    active: { text: "#7ce0a0", background: "#0e281b", border: "#286b45", dot: "#73d997" },
    absent: { text: "#ffadb4", background: "#412126", border: "#94505a" },
    overdue: { text: "#e8c985", background: "#322814", border: "#7a6030" },
  },
};

export type Palette = typeof palettes.light;
export const Theme = createContext<Palette>(palettes.light);
export const useTheme = () => useContext(Theme);
export const PageHeaderHeight = createContext(0);

export const ui = StyleSheet.create({
  fill: { flex: 1 },
  body: { padding: 16, gap: 12, flexGrow: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  stack: { gap: 6 },
  title: { fontSize: 25, lineHeight: 31, fontWeight: "700", letterSpacing: -0.65 },
  heading: { fontSize: 18, lineHeight: 23, fontWeight: "700", letterSpacing: -0.25 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  copy: { fontSize: 16, lineHeight: 22 },
  small: { fontSize: 14, lineHeight: 19 },
  input: { borderWidth: 1, borderRadius: 7, minHeight: 44, paddingHorizontal: 10, paddingVertical: 8, fontSize: 16, lineHeight: 22 },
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
  icon: Icon, trailingIcon: TrailingIcon, leading = false, subdued = false, compact = false, labelMinWidth, testID, ref, invalid, attendance,
}: {
  label?: string; onPress: () => void; kind?: "primary" | "secondary" | "text"; disabled?: boolean;
  selected?: boolean; accessibilityLabel?: string; flex?: boolean; icon?: LucideIcon; trailingIcon?: LucideIcon;
  leading?: boolean; subdued?: boolean; compact?: boolean; testID?: string; ref?: Ref<ComponentRef<typeof View>>; invalid?: boolean;
  attendance?: "present" | "absent"; labelMinWidth?: number;
}) {
  const color = useTheme();
  const [focused, setFocused] = useState(false);
  const mark = selected && attendance ? (attendance === "present" ? color.active : color.absent) : undefined;
  const filled = !mark && (kind === "primary" || selected);
  const ink = mark?.text ?? (filled ? color.actionText : subdued ? color.muted : color.text);
  return <Pressable ref={ref} testID={testID} accessibilityRole="button" accessibilityLabel={accessibilityLabel}
    accessibilityState={{ disabled, selected }} disabled={disabled} onPress={onPress}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    style={({ pressed }) => [ui.touch, flex && ui.fill, {
      justifyContent: leading ? "flex-start" : "center",
      paddingHorizontal: !label || (leading && kind === "text") ? 0 : compact ? 6 : 10,
      gap: compact ? 5 : 7,
      backgroundColor: mark?.background ?? (filled ? color.action : pressed ? color.hover : kind === "text" ? "transparent" : color.surface),
      borderColor: invalid ? color.error : focused ? color.focus : mark?.border ?? (filled ? color.action : kind === "text" ? "transparent" : color.frame),
      opacity: disabled ? 0.52 : pressed && filled ? 0.82 : 1,
    }]}>
    {Icon && <Icon size={label ? 16 : 18} strokeWidth={2} color={ink} />}
    {label !== undefined && <Text textBreakStrategy={labelMinWidth ? "simple" : undefined} style={[ui.label, {
      color: ink, flexShrink: 1, flexGrow: leading && TrailingIcon ? 1 : 0,
      textAlign: leading ? "left" : "center", fontWeight: leading ? "400" : "600", minWidth: labelMinWidth,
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
    minWidth: 0, minHeight: 44, borderWidth: 1, borderRadius: 8, paddingLeft: 10,
    borderColor: focused ? color.focus : "transparent", backgroundColor: color.pale,
  }]}>
    <Search size={16} color={color.subtle} />
    <TextInput testID={testID} accessibilityLabel={label ?? placeholder} value={value} onChangeText={change} placeholder={placeholder}
      autoCapitalize="none" autoCorrect={false} placeholderTextColor={color.muted} returnKeyType="search"
      keyboardAppearance={color.mode === "dark" ? "dark" : "light"}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={{ flex: 1, minWidth: 0, minHeight: 42, paddingRight: value ? 0 : 10, paddingVertical: 8,
        fontSize: 15, lineHeight: 20, color: color.text }} />
    {!!value && <Button testID={testID && testID + "-clear"} icon={X} kind="text" subdued accessibilityLabel="Clear search" onPress={() => change("")} />}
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
    <View style={ui.row}>
      <Button testID="entry-cancel" label="Cancel" kind="text" onPress={cancel} disabled={busy} />
      <Button testID="entry-submit" label={busy ? "Saving…" : label} kind="primary" flex onPress={save}
        disabled={busy || disabled} />
    </View>
    {saveAnother && <Button testID="entry-submit-another" label="Save and add another"
      onPress={saveAnother} disabled={busy || disabled} />}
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
  const headerHeight = useContext(PageHeaderHeight);
  return <KeyboardAvoidingView style={[ui.fill, { backgroundColor: pale ? color.pale : color.background }]}
    behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={top + headerHeight}>
    <ScrollView {...scrollProps} ref={scrollRef} style={ui.fill} contentContainerStyle={[ui.body, scrollProps.contentContainerStyle]}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">{children}</ScrollView>
    {footer}
  </KeyboardAvoidingView>;
}

export function ScreenLayer({ hidden, children }: { hidden: boolean; children: ReactNode }) {
  // Keep scroll positions and search state while another screen covers this one.
  return <View aria-hidden={hidden} accessibilityElementsHidden={hidden} importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
    pointerEvents={hidden ? "none" : "auto"} style={[StyleSheet.absoluteFill, hidden && { opacity: 0 }]}>{children}</View>;
}

export function Sheet({ title, close, children, avoidKeyboard, footer, closeID = "sheet-close", visible = true, onDismiss }: {
  title: string; close: () => void; children: ReactNode; avoidKeyboard?: boolean; footer?: ReactNode;
  closeID?: string; visible?: boolean; onDismiss?: () => void;
}) {
  const color = useTheme();
  const content = <View accessibilityViewIsModal style={{
    backgroundColor: color.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 16, paddingBottom: 12,
    paddingTop: 8, gap: 4, maxHeight: "86%", borderTopWidth: 1, borderColor: color.frame,
  }}>
    <View aria-hidden style={{ height: 4, width: 38, borderRadius: 2, backgroundColor: color.frame, alignSelf: "center" }} />
    <View style={ui.between}>
      <View style={{ flex: 1 }}><Title small>{title}</Title></View>
      <Button testID={closeID} icon={X} kind="text" accessibilityLabel="Close" onPress={close} />
    </View>
    <ScrollView style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: 8, paddingBottom: footer ? 8 : 4 }}>{children}</ScrollView>
    {footer}
  </View>;
  return <Modal animationType="fade" transparent visible={visible} onRequestClose={close} onDismiss={onDismiss}>
    <SafeAreaView style={[ui.fill, { backgroundColor: color.backdrop, justifyContent: "flex-end" }]}>
      {avoidKeyboard ? <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={[ui.fill, { justifyContent: "flex-end" }]}>{content}</KeyboardAvoidingView> : content}
    </SafeAreaView>
  </Modal>;
}
