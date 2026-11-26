import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { AccessibilityInfo, Keyboard, Platform, type ScrollView, type TextInput, View } from "react-native";
import { Check, X } from "lucide-react-native";
import type { Field } from "../shared/contracts";
import { trackingRegisterIcon } from "./tracking-icons";
import { Button, Copy, DockSpace, Group, Page, Title, ui, useTheme } from "./ui";

type Anchor = ComponentRef<typeof View>;
type Control = ComponentRef<typeof TextInput> | Anchor;
type Navigation = {
  bindAnchor: (id: string, view: Anchor | null) => void;
  bindControl: (id: string, view: Control | null) => void;
  focus: (id: string) => void;
  textFields: string[];
  textFocused: (id: string) => void;
  textBlurred: (id: string) => void;
};
const EntryNavigation = createContext<Navigation | null>(null);
const sheetInset = 12;

function useEntryField(id: string) {
  const navigation = useContext(EntryNavigation);
  const bindAnchor = navigation?.bindAnchor;
  const bindControl = navigation?.bindControl;
  const attachAnchor = useCallback((view: Anchor | null) => bindAnchor?.(id, view), [bindAnchor, id]);
  const attachControl = useCallback((view: Control | null) => bindControl?.(id, view), [bindControl, id]);
  const current = navigation?.textFields.indexOf(id) ?? -1;
  const next = current < 0 ? undefined : navigation?.textFields[current + 1];
  return {
    attachAnchor: bindAnchor ? attachAnchor : undefined,
    attachControl: bindControl ? attachControl : undefined,
    onFocus: () => navigation?.textFocused(id),
    onBlur: () => navigation?.textBlurred(id),
    returnKeyType: navigation ? next ? "next" as const : "done" as const : undefined,
    onSubmitEditing: next ? () => navigation?.focus(next) : undefined,
  };
}

export function EntryControl({ id, children }: { id: string; children: (field: ReturnType<typeof useEntryField>) => ReactNode }) {
  return children(useEntryField(id));
}

export function EntryPage({ children, footer, fields, error, errorField = error?.field, heading, metric, siteName, close }: {
  children: ReactNode; footer: ReactNode; fields: readonly Field[];
  error?: { message: string; field?: string }; errorField?: string;
  heading?: string; metric?: string; siteName?: string; close?: () => void;
}) {
  const color = useTheme();
  const anchors = useRef(new Map<string, Anchor>());
  const controls = useRef(new Map<string, Control>());
  const bindAnchor = useCallback((id: string, view: Anchor | null) => {
    if (view) anchors.current.set(id, view);
    else anchors.current.delete(id);
  }, []);
  const bindControl = useCallback((id: string, view: Control | null) => {
    if (view) controls.current.set(id, view);
    else controls.current.delete(id);
  }, []);
  const focus = useCallback((id: string) => controls.current.get(id)?.focus(), []);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const viewport = useRef({ offset: 0, height: 0 });
  const focused = useRef<string>(null);
  const textFields = fields.filter(field => !field.locked && !field.options &&
    (field.dataType === "text" || field.dataType === "number")).map(field => field.id);
  const textError = !!errorField && textFields.includes(errorField);

  const reveal = useCallback((id: string, alignStart = false, after?: () => void) => {
    const anchor = anchors.current.get(id);
    const content = scroll.current?.getInnerViewRef();
    if (!anchor || !content) return;
    anchor.measureLayout(content, (_x, y, _width, rowHeight) => {
      const { height, offset } = viewport.current;
      const inset = 8;
      if (height > 0) {
        const target = alignStart || y < offset + inset || rowHeight > height - inset * 2 ? y - inset
          : y + rowHeight > offset + height - inset ? y + rowHeight + inset - height : offset;
        if (Math.abs(target - offset) > 1) scroll.current?.scrollTo({ y: Math.max(0, target), animated: false });
      }
      after?.();
    }, () => after?.());
  }, []);

  useEffect(() => {
    if (!error || !errorField) return;
    const frame = requestAnimationFrame(() => {
      if (!textError) Keyboard.dismiss();
      const control = controls.current.get(errorField);
      control?.focus();
      reveal(errorField, true, () => {
        if (control) AccessibilityInfo.sendAccessibilityEvent(control, "focus");
      });
    });
    const shown = textError ? Keyboard.addListener("keyboardDidShow", () => {
      if (focused.current === errorField) reveal(errorField, true);
    }) : undefined;
    return () => { cancelAnimationFrame(frame); shown?.remove(); };
  }, [error, errorField, reveal, textError]);

  const header = heading && <View style={{ paddingTop: 8, paddingBottom: 3, paddingHorizontal: 16, gap: 6 }}>
    <View aria-hidden style={{ width: 35, height: 4, borderRadius: 2, backgroundColor: color.frame, alignSelf: "center" }} />
    <View style={[ui.between, { alignItems: "flex-start" }]}>
      <View style={[ui.fill, { gap: 2 }]}>
        <Title icon={metric ? trackingRegisterIcon(metric) : undefined}>{heading}</Title>
        {siteName && <Copy tone="muted" small>{siteName}</Copy>}
      </View>
      {close && <Button testID="entry-cancel" accessibilityLabel="Close entry" icon={X} pill onPress={close} />}
    </View>
  </View>;
  const page = <Page header={header} footer={footer} scrollRef={scroll} scrollEventThrottle={16}
    keyboardOffset={heading && Platform.OS === "android" ? sheetInset : 0}
    contentContainerStyle={heading ? { paddingTop: 8 } : undefined}
    onScroll={event => { viewport.current.offset = event.nativeEvent.contentOffset.y; }}
    onLayout={event => {
      viewport.current.height = event.nativeEvent.layout.height;
      const target = focused.current ?? errorField;
      if (target) reveal(target, target === errorField);
    }}>
    {children}
  </Page>;
  return <EntryNavigation.Provider value={{ bindAnchor, bindControl, focus, textFields,
    textFocused: id => { focused.current = id; reveal(id, id === errorField); },
    textBlurred: id => { if (focused.current === id) focused.current = null; },
  }}>
    <DockSpace.Provider value={0}>
      {heading ? <View style={[ui.fill, { backgroundColor: color.backdrop, paddingTop: sheetInset }]}>
        <View style={[ui.fill, { borderTopLeftRadius: 25, borderTopRightRadius: 25, overflow: "hidden" }]}>{page}</View>
      </View> : page}
    </DockSpace.Provider>
  </EntryNavigation.Provider>;
}

export function SavedFeedback() {
  const color = useTheme();
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), 4000);
    return () => clearTimeout(timer);
  }, []);
  return visible && <Group style={[ui.row, { padding: 10 }]}><View accessibilityLiveRegion="polite" style={ui.row}>
    <Check size={16} color={color.active.text} /><Copy small>Entry saved.</Copy>
  </View></Group>;
}
