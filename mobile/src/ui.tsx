import { createContext, useContext, useEffect, useMemo, useState, type ComponentRef, type ReactNode, type Ref } from "react";
import {
  AccessibilityInfo, ActivityIndicator, Keyboard, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, RefreshControl, ScrollView, StyleSheet,
  Text, TextInput, Vibration, View,
  type ScrollViewProps, type StyleProp, type ViewStyle,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Plus, Search, X, type LucideIcon } from "lucide-react-native";
import type { useLocalDraft } from "./draft";
import { font } from "./typography";

export const palettes = {
  light: {
    mode: "light",
    background: "#f0f1f2", pale: "#e9ebed", surface: "#ffffff", text: "#17191c", muted: "#555b63",
    subtle: "#656b73", line: "#e1e4e8", frame: "#cbd0d6", soft: "#f4f5f6", hover: "#f0f2f4",
    chrome: "#fffffff0", chromeEdge: "#ffffff", tab: "#e8eaed",
    dockWash: "#ffffffb8", dockSelection: "#17191c12",
    action: "#111214", actionText: "#ffffff", selected: "#000000", selectedText: "#ffffff", selectedBorder: "transparent",
    focus: "#41464d", error: "#a33232", backdrop: "#0007",
    active: { text: "#145b32", background: "#e5f5e9", border: "#75bd8b", dot: "#19834a" },
    absent: { text: "#a41f29", background: "#fce5e7", border: "#d78c93" },
    overdue: { text: "#846319", background: "#fff8e5", border: "#e6d4a3" },
  },
  dark: {
    mode: "dark",
    background: "#15171a", pale: "#292c30", surface: "#22252a", text: "#f5f6f7", muted: "#c4c8cd",
    subtle: "#aeb4bb", line: "#393e45", frame: "#565d66", soft: "#2b2f34", hover: "#30353b",
    chrome: "#262a2fee", chromeEdge: "#4a5058", tab: "#41474f",
    dockWash: "#22252ab8", dockSelection: "#ffffff20",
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
export const DockSpace = createContext(0);
export const KeyboardShown = createContext(false);
type RecordAction = { label: string; open: () => void; testID?: string; showLabel?: boolean };

export function useKeyboardShown() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", () => setShown(true));
    const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => setShown(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return shown;
}

const NativeSettings = createContext({ reduceMotion: true, reduceTransparency: true });
export const useReduceTransparency = () => useContext(NativeSettings).reduceTransparency;

export function NativePreferences({ children }: { children: ReactNode }) {
  const [reduceMotion, motion] = useState(true);
  const [reduceTransparency, transparency] = useState(true);
  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (mounted) motion(value); }).catch(() => {});
    const movement = AccessibilityInfo.addEventListener("reduceMotionChanged", motion);
    const material = Platform.OS === "ios" ? AccessibilityInfo.addEventListener("reduceTransparencyChanged", transparency) : undefined;
    if (Platform.OS === "ios") {
      void AccessibilityInfo.isReduceTransparencyEnabled().then(value => { if (mounted) transparency(value); }).catch(() => {});
    }
    return () => { mounted = false; movement.remove(); material?.remove(); };
  }, []);
  return <NativeSettings.Provider value={{ reduceMotion, reduceTransparency }}>{children}</NativeSettings.Provider>;
}

function useChrome() {
  const color = useTheme();
  const settings = useContext(NativeSettings);
  return { ...settings, backgroundColor: settings.reduceTransparency ? color.surface : color.chrome };
}

export function useSelectionFeedback() {
  const { reduceMotion } = useContext(NativeSettings);
  return () => { if (Platform.OS === "android" && !reduceMotion) Vibration.vibrate(8); };
}

export const ui = StyleSheet.create({
  fill: { flex: 1 },
  body: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 20, gap: 14, flexGrow: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  stack: { gap: 6 },
  title: { ...font.bold, fontSize: 30, lineHeight: 36, letterSpacing: -0.75 },
  heading: { ...font.semibold, fontSize: 18, lineHeight: 24, letterSpacing: -0.3 },
  label: { ...font.medium, fontSize: 15, lineHeight: 21 },
  copy: { ...font.regular, fontSize: 15, lineHeight: 22 },
  small: { ...font.regular, fontSize: 14, lineHeight: 20 },
  input: { ...font.regular, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, minHeight: 50,
    paddingHorizontal: 14, paddingVertical: 11, fontSize: 16, lineHeight: 22 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 16, gap: 12 },
  group: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  raised: { overflow: "visible", shadowColor: "#000", shadowOpacity: 0.045, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth },
  floatingInsets: { left: 16, right: 16 },
  floating: { shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 4 },
  touch: {
    borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, minHeight: 48, minWidth: 44,
    flexDirection: "row", gap: 7, justifyContent: "center", alignItems: "center",
    paddingVertical: 8, paddingHorizontal: 11,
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

export function Title({ children, small = false, icon: Icon, numeric }: {
  children: ReactNode; small?: boolean; icon?: LucideIcon; numeric?: boolean;
}) {
  const color = useTheme();
  const heading = <Text accessibilityRole="header"
    style={[small ? ui.heading : ui.title, numeric && font.tabular, Icon && { flexShrink: 1 }, { color: color.text }]}>{children}</Text>;
  return Icon ? <View style={ui.row}><Icon size={small ? 17 : 20} aria-hidden color={color.text} />{heading}</View> : heading;
}

export function Group({ children, style, raised = false }: { children: ReactNode; style?: StyleProp<ViewStyle>; raised?: boolean }) {
  const color = useTheme();
  return <View style={[ui.group, raised && color.mode === "light" && ui.raised,
    { backgroundColor: color.surface, borderColor: color.line }, style]}>{children}</View>;
}

export function Button({
  label, onPress, kind = "secondary", disabled = false, selected, accessibilityLabel, flex = false,
  icon: Icon, trailingIcon: TrailingIcon, leading = false, subdued = false, compact = false, smallLabel = false, labelMinWidth, reserveIcon, testID, ref, invalid, attendance, pill, expanded, segment, destructive,
}: {
  label?: string; onPress: () => void; kind?: "primary" | "secondary" | "text"; disabled?: boolean;
  selected?: boolean; accessibilityLabel?: string; flex?: boolean; icon?: LucideIcon; trailingIcon?: LucideIcon;
  leading?: boolean; subdued?: boolean; compact?: boolean; smallLabel?: boolean; testID?: string; ref?: Ref<ComponentRef<typeof View>>; invalid?: boolean;
  attendance?: "present" | "absent"; labelMinWidth?: number; reserveIcon?: boolean; pill?: boolean; expanded?: boolean; segment?: boolean; destructive?: boolean;
}) {
  const color = useTheme();
  const [focused, setFocused] = useState(false);
  const mark = selected && attendance ? (attendance === "present" ? color.active : color.absent) : undefined;
  const filled = !mark && !segment && (kind === "primary" || selected);
  const fill = destructive ? "#8e3931" : color.action;
  const ink = mark?.text ?? (filled ? destructive ? "#fff" : color.actionText : destructive ? color.error : subdued || segment && !selected ? color.muted : color.text);
  return <Pressable ref={ref} testID={testID} accessibilityRole={segment ? "tab" : "button"} accessibilityLabel={accessibilityLabel}
    accessibilityState={{ disabled, selected, expanded }} disabled={disabled} onPress={onPress}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    style={({ pressed }) => [ui.touch, flex && ui.fill, pill && { borderRadius: 999 }, smallLabel && { minHeight: 44 }, {
      justifyContent: leading ? "flex-start" : "center",
      paddingHorizontal: !label || (leading && kind === "text") ? 0 : compact ? 6 : 10,
      gap: compact ? 5 : 7,
      backgroundColor: mark?.background ?? (filled ? fill : pressed ? color.hover : kind === "text" && !(segment && selected) ? "transparent" : color.surface),
      borderColor: invalid ? color.error : focused ? color.focus : mark?.border ?? (filled ? fill : kind === "text" && !(segment && selected) ? "transparent" : color.frame),
      opacity: disabled ? 0.52 : pressed && filled ? 0.82 : 1,
    }]}>
    {Icon ? <Icon size={label ? 18 : 19} strokeWidth={1.85} color={ink} /> : reserveIcon && <View style={{ width: 18 }} /> }
    {label !== undefined && <Text textBreakStrategy={labelMinWidth ? "simple" : undefined} style={[smallLabel ? ui.small : ui.label, !leading && font.semibold, {
      color: ink, flexShrink: 1, flexGrow: leading && TrailingIcon ? 1 : 0,
      textAlign: leading ? "left" : "center", minWidth: labelMinWidth,
    }]}>{label}</Text>}
    {TrailingIcon && <TrailingIcon size={16} strokeWidth={1.85} color={ink} />}
  </Pressable>;
}

export function SearchInput({ value, change, placeholder, label, testID, floating, opaque }: {
  value: string; change: (value: string) => void; placeholder: string; label?: string; testID?: string;
  floating?: boolean; opaque?: boolean;
}) {
  const color = useTheme();
  const chrome = useChrome();
  const [focused, setFocused] = useState(false);
  return <View style={[ui.row, floating && ui.floating, {
    minWidth: 0, minHeight: opaque && !floating ? 48 : 50, borderWidth: StyleSheet.hairlineWidth,
    borderRadius: floating ? 999 : 12, paddingLeft: floating ? 14 : 10,
    borderColor: focused ? color.focus : opaque ? color.frame : floating ? color.chromeEdge : "transparent",
    backgroundColor: opaque ? color.surface : floating ? chrome.backgroundColor : color.pale,
  }]}>
    <Search size={19} color={color.subtle} />
    <TextInput testID={testID} accessibilityLabel={label ?? placeholder} value={value} onChangeText={change} placeholder={placeholder}
      autoCapitalize="none" autoCorrect={false} placeholderTextColor={color.muted} returnKeyType="search"
      keyboardAppearance={color.mode === "dark" ? "dark" : "light"} accessibilityRole="search"
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={{ ...font.regular, flex: 1, minWidth: 0, minHeight: 42, paddingRight: value ? 0 : 10, paddingVertical: 8,
        fontSize: 15, lineHeight: 20, color: color.text }} />
    {!!value && <Button testID={testID && testID + "-clear"} icon={X} kind="text" subdued accessibilityLabel="Clear search" onPress={() => change("")} />}
  </View>;
}

export function FieldLabel({ children, required }: { children: ReactNode; required?: boolean }) {
  const color = useTheme();
  return <Text style={[ui.label, font.semibold, { color: color.text }]}>{children}{required && <Text style={{ color: color.subtle }}> *</Text>}</Text>;
}

export function FormActions({ cancel, save, saveAnother, label, busy, disabled, draft, dirty, error, errorShownAtField, keepRepeatVisible }: {
  cancel?: () => void; save: () => void; saveAnother?: () => void;
  label: string; busy: boolean; disabled?: boolean;
  draft: Pick<ReturnType<typeof useLocalDraft>, "savedLocally" | "storageWarning" | "pending">;
  dirty: boolean; error?: string; errorShownAtField?: boolean; keepRepeatVisible?: boolean;
}) {
  const color = useTheme();
  const keyboard = useContext(KeyboardShown);
  const { savedLocally, storageWarning, pending } = draft;
  const showSaveError = error && !errorShownAtField;
  const interrupted = !!pending && !busy;
  return <View style={{
    backgroundColor: color.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, gap: 4,
    paddingHorizontal: 16, paddingTop: 8, paddingBottom: 5,
  }}>
    <View accessibilityLiveRegion="polite" style={{ gap: 5 }}>
      {dirty && !pending && !busy && <Group style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 9, backgroundColor: color.soft }}>
        <Copy small tone="muted">{savedLocally ? "Draft saved on this device" : "Unsaved draft"}</Copy>
      </Group>}
      {!!storageWarning && storageWarning !== error && <Copy tone="error">{storageWarning}</Copy>}
      {interrupted && <Group style={{ gap: 3, padding: 10, borderRadius: 9, backgroundColor: color.overdue.background, borderColor: color.overdue.border }}>
        <Text style={[ui.small, font.semibold, { color: color.overdue.text }]}>Save couldn’t be confirmed</Text>
        <Text style={[ui.small, { color: color.overdue.text }]}>Check your connection, then tap {label} to check and retry.</Text>
      </Group>}
      {showSaveError && <Copy tone="error">{error}</Copy>}
    </View>
    <View style={ui.row}>
      {cancel && <Button testID="form-cancel" label="Cancel" onPress={cancel} disabled={busy} />}
      <Button testID="entry-submit" label={busy ? "Saving…" : label} kind="primary" flex onPress={save}
        disabled={busy || disabled} />
    </View>
    {saveAnother && (!keyboard || keepRepeatVisible) && <Button testID="entry-submit-another" label="Save and add another" kind="text" subdued
      onPress={saveAnother} disabled={busy || disabled} />}
  </View>;
}

export function Notice({ children }: { children: ReactNode }) {
  const color = useTheme();
  return <View style={[ui.card, { backgroundColor: color.soft, borderColor: color.line }]} accessibilityLiveRegion="polite">
    <Copy tone="muted">{children}</Copy>
  </View>;
}

export function Loading({ label }: { label: string }) {
  const color = useTheme();
  return <View style={ui.centered} accessibilityLiveRegion="polite"><ActivityIndicator color={color.text} />
    <Copy tone="muted">{label}</Copy></View>;
}

export function LoadingOutline({ label }: { label: string }) {
  const color = useTheme();
  return <Group style={{ padding: 16, gap: 12 }}>
    <View accessibilityLiveRegion="polite"><Copy small tone="muted">{label}</Copy></View>
    <View aria-hidden style={{ height: 8, width: "66%", borderRadius: 4, backgroundColor: color.soft }} />
    <View aria-hidden style={{ height: 8, width: "43%", borderRadius: 4, backgroundColor: color.soft }} />
  </Group>;
}

export function Failure({ message, retry }: { message: string; retry: () => void }) {
  return <View style={[ui.centered, { alignItems: "flex-start" }]} accessibilityLiveRegion="polite">
    <Copy tone="error">{message}</Copy><Button label="Try again" onPress={retry} />
  </View>;
}

export type PullRefresh = { refreshing: boolean; reload: () => void; enabled?: boolean };

export function refreshControl({ refreshing, reload, enabled = true }: PullRefresh, color: Palette) {
  // Android wraps the scroll view in this control. Disable it in place while the screen is hidden.
  return <RefreshControl enabled={enabled} refreshing={enabled && refreshing} onRefresh={enabled ? reload : undefined} tintColor={color.muted}
    colors={[color.text]} progressBackgroundColor={color.surface} />;
}

export function ReadFailure({ error, data, reload }: { error?: string; data: unknown; reload: () => void }) {
  if (!error) return null;
  if (data === undefined) return <Failure message={error} retry={reload} />;
  return <View accessibilityLiveRegion="polite" style={ui.wrap}>
    <View style={{ flexGrow: 1, flexBasis: 155 }}>
      <Copy small tone="muted">Couldn’t refresh. Showing the last loaded data.</Copy>
    </View>
    <Button label="Retry refresh" kind="text" onPress={reload} />
  </View>;
}

function FloatingRecordButton({ label, open, testID = "register-add", showLabel }: RecordAction) {
  const color = useTheme();
  const feedback = useSelectionFeedback();
  return <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label}
    onPress={() => { Keyboard.dismiss(); feedback(); open(); }}
    style={({ pressed }) => [ui.raised, ui.row, showLabel ? { minHeight: 48, paddingHorizontal: 16, paddingVertical: 9, flexShrink: 1 }
      : { width: 52, height: 52 }, {
      borderRadius: 26, justifyContent: "center",
      backgroundColor: color.action, opacity: pressed ? 0.8 : 1,
      borderWidth: StyleSheet.hairlineWidth, borderColor: color.action,
    }]}>
    <Plus aria-hidden size={showLabel ? 18 : 24} strokeWidth={1.75} color={color.actionText} />
    {showLabel && <Text style={[ui.label, font.semibold, { color: color.actionText, flexShrink: 1 }]}>{label}</Text>}
  </Pressable>;
}

type PageChrome = {
  header?: ReactNode; footer?: ReactNode; search?: ReactNode; recordAction?: RecordAction;
  pullRefresh?: PullRefresh;
};

export function Page({ children, scrollRef, header, footer, search, recordAction, pullRefresh, ...scrollProps }: ScrollViewProps & PageChrome & {
  children: ReactNode; scrollRef?: Ref<ComponentRef<typeof ScrollView>>;
}) {
  return <PageLayout {...{ header, footer, search, recordAction, pullRefresh }}
    contentContainerStyle={scrollProps.contentContainerStyle}>
    {layout => <ScrollView {...scrollProps} ref={scrollRef} style={ui.fill}
      refreshControl={layout.refreshControl ?? scrollProps.refreshControl} contentContainerStyle={layout.contentContainerStyle}
      keyboardShouldPersistTaps="handled" keyboardDismissMode={scrollProps.keyboardDismissMode ?? "on-drag"}>{children}</ScrollView>}
  </PageLayout>;
}

export function PageLayout({ children, header, footer, search, recordAction, pullRefresh, contentContainerStyle }: PageChrome & {
  contentContainerStyle?: ScrollViewProps["contentContainerStyle"];
  children: (layout: Pick<ScrollViewProps, "contentContainerStyle" | "refreshControl">) => ReactNode;
}) {
  const color = useTheme();
  const { top } = useSafeAreaInsets();
  const headerHeight = useContext(PageHeaderHeight);
  const dock = useContext(DockSpace);
  const keyboard = useContext(KeyboardShown);
  const action = dock && !keyboard ? recordAction : undefined;
  const hasControls = !!(search || action);
  return <KeyboardAvoidingView style={[ui.fill, { backgroundColor: color.background }]}
    behavior="padding" keyboardVerticalOffset={top + headerHeight}>
    <View style={[ui.fill, dock > 0 && { paddingBottom: dock + (hasControls || footer ? 12 : 0) }]}>
      {header}
      {children({
        refreshControl: pullRefresh ? refreshControl(pullRefresh, color) : undefined,
        contentContainerStyle: [ui.body, contentContainerStyle],
      })}
      {hasControls && <View pointerEvents="box-none"
        style={[ui.row, { marginHorizontal: 16, alignItems: "flex-end", justifyContent: "flex-end", gap: 12 }]}>
        {search && <View style={{ flex: 1, minWidth: 0 }}>{search}</View>}
        {action && <FloatingRecordButton {...action} />}
      </View>}
      {footer}
    </View>
  </KeyboardAvoidingView>;
}

export function ScreenLayer({ hidden, children, keepVisible }: { hidden: boolean; children: ReactNode; keepVisible?: boolean }) {
  // Keep scroll positions and search state while another screen covers this one.
  return <View aria-hidden={hidden} accessibilityElementsHidden={hidden} importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
    pointerEvents={hidden ? "none" : "auto"} style={[StyleSheet.absoluteFill, hidden && !keepVisible && { opacity: 0 }]}>{children}</View>;
}

export const SiteContentReady = createContext(true);

export function Sheet({ title, context, prominent, close, children, avoidKeyboard, footer, closeID = "sheet-close", visible = true, onDismiss }: {
  title: string; context?: ReactNode; prominent?: boolean; close: () => void; children: ReactNode; avoidKeyboard?: boolean; footer?: ReactNode;
  closeID?: string; visible?: boolean; onDismiss?: () => void;
}) {
  const color = useTheme();
  const { reduceMotion } = useContext(NativeSettings);
  const authorized = useContext(SiteContentReady);
  const largeTitle = prominent || !!context;
  const gesture = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_event, { dx, dy }) => dy > 9 && dy > Math.abs(dx) * 1.4,
    onPanResponderRelease: (_event, { dy, vy }) => { if (dy > 48 || (dy > 18 && vy > 0.9)) close(); },
  }), [close]);
  const content = <View accessibilityViewIsModal style={{
    backgroundColor: color.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 18, paddingBottom: 14,
    gap: 6, maxHeight: "93%", borderTopWidth: StyleSheet.hairlineWidth, borderColor: color.frame,
  }}>
    <View {...gesture.panHandlers} aria-hidden style={{ height: 18, justifyContent: "center", alignItems: "center" }}>
      <View style={{ height: 4, width: 36, borderRadius: 2, backgroundColor: color.frame }} />
    </View>
    <View style={[ui.between, largeTitle && { paddingTop: 4, paddingBottom: 6 }]}>
      <View style={{ flex: 1 }}>
        {largeTitle ? <>
          <Text accessibilityRole="header" style={[font.bold, { fontSize: 24, lineHeight: 30, color: color.text }]}>{title}</Text>
          {context}
        </> : <Title small>{title}</Title>}
      </View>
      <Button testID={closeID} icon={X} pill kind="text" accessibilityLabel="Close" onPress={close} />
    </View>
    <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      contentContainerStyle={{ gap: 8, paddingBottom: footer ? 8 : 4 }}>{children}</ScrollView>
    {footer}
  </View>;
  return <Modal animationType={reduceMotion ? "none" : "slide"} transparent visible={authorized && visible} onRequestClose={close} onDismiss={onDismiss}>
    <SafeAreaView style={[ui.fill, { backgroundColor: color.backdrop, justifyContent: "flex-end" }]}>
      <Pressable accessible={false} importantForAccessibility="no" style={StyleSheet.absoluteFill} onPress={close} />
      {avoidKeyboard ? <KeyboardAvoidingView behavior="padding"
        pointerEvents="box-none" style={[ui.fill, { justifyContent: "flex-end" }]}>{content}</KeyboardAvoidingView> : content}
    </SafeAreaView>
  </Modal>;
}
