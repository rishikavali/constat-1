import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { AccessibilityInfo, Keyboard, StyleSheet, Text, type ScrollView, type TextInput, View } from "react-native";
import { Check, X } from "lucide-react-native";
import type { Field } from "../shared/contracts";
import { font } from "./typography";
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

export function EntryTop({ title, subtitle, close, closeLabel = "Close expense form" }: {
  title?: string; subtitle?: string; close?: () => void; closeLabel?: string;
}) {
  const color = useTheme();
  if (subtitle) return <View style={{ marginHorizontal: 20, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: color.line }}>
    <View style={[ui.row, { minHeight: 54, paddingVertical: 3 }]}>
      {close && <Button testID="entry-cancel" icon={X} accessibilityLabel={closeLabel} kind="text" onPress={close} />}
      <View style={{ flex: 1, alignItems: "center" }}>
        <Text style={[ui.label, font.semibold, { color: color.text }]}>{title}</Text>
        <Text numberOfLines={1} style={[ui.small, { color: color.muted, fontSize: 12, lineHeight: 16 }]}>{subtitle}</Text>
      </View>
      {close && <View style={{ width: 44 }} />}
    </View>
  </View>;
  return <View style={{ paddingTop: 2, paddingHorizontal: 16 }}>
    <View style={[ui.row, { minHeight: 44 }]}>
      {close && <Button testID="entry-cancel" label="Cancel" kind="text" leading onPress={close} />}
      {title && <View style={{ flex: 1, alignItems: "center" }}><Copy>{title}</Copy></View>}
      {close && <View style={{ width: 55 }} />}
    </View>
  </View>;
}

export function EntryPage({ children, footer, fields, error, errorField = error?.field, heading, contextTitle, contextSubtitle, siteName, close, closeLabel }: {
  children: ReactNode; footer: ReactNode; fields: readonly Field[];
  error?: { message: string; field?: string }; errorField?: string;
  heading?: string; contextTitle?: string; contextSubtitle?: string; siteName?: string; close?: () => void; closeLabel?: string;
}) {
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

  const page = <Page header={heading && <EntryTop title={contextTitle} subtitle={contextSubtitle} close={close} closeLabel={closeLabel} />}
    footer={footer} scrollRef={scroll} scrollEventThrottle={16}
    contentContainerStyle={heading ? { paddingTop: contextSubtitle ? 18 : 0, paddingHorizontal: contextSubtitle ? 20 : 16, gap: 12 } : undefined}
    onScroll={event => { viewport.current.offset = event.nativeEvent.contentOffset.y; }}
    onLayout={event => {
      viewport.current.height = event.nativeEvent.layout.height;
      const target = focused.current ?? errorField;
      if (target) reveal(target, target === errorField);
    }}>
    {heading && <View style={{ gap: 2 }}><Title>{heading}</Title>
      {siteName && !contextSubtitle && <Copy tone="muted">{siteName}</Copy>}
    </View>}
    {children}
  </Page>;
  return <EntryNavigation.Provider value={{ bindAnchor, bindControl, focus, textFields,
    textFocused: id => { focused.current = id; reveal(id, id === errorField); },
    textBlurred: id => { if (focused.current === id) focused.current = null; },
  }}>
    <DockSpace.Provider value={0}>{page}</DockSpace.Provider>
  </EntryNavigation.Provider>;
}

export function SavedFeedback({ persistent = false }: { persistent?: boolean } = {}) {
  const color = useTheme();
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    if (persistent) return;
    const timer = setTimeout(() => setVisible(false), 4000);
    return () => clearTimeout(timer);
  }, [persistent]);
  return visible && <Group style={[ui.row, { padding: 10, borderRadius: 10, backgroundColor: color.active.background, borderColor: color.active.border }]}>
    <View accessibilityLiveRegion="polite" style={ui.row}>
    <Check aria-hidden size={16} color={color.active.text} />
    <Text style={[ui.small, font.semibold, { color: color.active.text }]}>Entry saved.</Text>
  </View></Group>;
}
