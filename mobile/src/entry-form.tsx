import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { AccessibilityInfo, Keyboard, type ScrollView, type TextInput, View } from "react-native";
import type { Field } from "../shared/contracts";
import { Copy, Page } from "./ui";

type Anchor = ComponentRef<typeof View>;
type Control = ComponentRef<typeof TextInput> | Anchor;
type Navigation = {
  anchors: Map<string, Anchor>;
  controls: Map<string, Control>;
  textFields: string[];
  textFocused: (id: string) => void;
  textBlurred: (id: string) => void;
};
const EntryNavigation = createContext<Navigation | null>(null);

export function useEntryField(id: string) {
  const navigation = useContext(EntryNavigation);
  const anchors = navigation?.anchors;
  const controls = navigation?.controls;
  const anchorRef = useCallback((view: Anchor | null) => {
    if (view) anchors?.set(id, view);
    else anchors?.delete(id);
  }, [anchors, id]);
  const controlRef = useCallback((view: Control | null) => {
    if (view) controls?.set(id, view);
    else controls?.delete(id);
  }, [controls, id]);
  const current = navigation?.textFields.indexOf(id) ?? -1;
  const next = current < 0 ? undefined : navigation?.textFields[current + 1];
  return {
    anchorRef: anchors ? anchorRef : undefined,
    controlRef: controls ? controlRef : undefined,
    onFocus: () => navigation?.textFocused(id),
    onBlur: () => navigation?.textBlurred(id),
    returnKeyType: navigation ? next ? "next" as const : "done" as const : undefined,
    onSubmitEditing: next ? () => controls?.get(next)?.focus() : undefined,
  };
}

export function EntryControl({ id, children }: { id: string; children: (field: ReturnType<typeof useEntryField>) => ReactNode }) {
  return children(useEntryField(id));
}

export function EntryPage({ children, footer, fields, error, errorField = error?.field }: {
  children: ReactNode; footer: ReactNode; fields: readonly Field[];
  error?: { message: string; field?: string }; errorField?: string;
}) {
  const anchors = useRef(new Map<string, Anchor>()).current;
  const controls = useRef(new Map<string, Control>()).current;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const viewport = useRef({ offset: 0, height: 0 });
  const focused = useRef<string>(null);
  const textFields = fields.filter(field => !field.locked && !field.options &&
    (field.dataType === "text" || field.dataType === "number")).map(field => field.id);
  const textError = !!errorField && textFields.includes(errorField);

  const reveal = useCallback((id: string, alignStart = false, after?: () => void) => {
    const anchor = anchors.get(id);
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
  }, [anchors]);

  useEffect(() => {
    if (!error || !errorField) return;
    const frame = requestAnimationFrame(() => {
      if (!textError) Keyboard.dismiss();
      const control = controls.get(errorField);
      control?.focus();
      reveal(errorField, true, () => {
        if (control) AccessibilityInfo.sendAccessibilityEvent(control, "focus");
      });
    });
    const shown = textError ? Keyboard.addListener("keyboardDidShow", () => {
      if (focused.current === errorField) reveal(errorField, true);
    }) : undefined;
    return () => { cancelAnimationFrame(frame); shown?.remove(); };
  }, [controls, error, errorField, reveal, textError]);

  return <EntryNavigation.Provider value={{ anchors, controls, textFields,
    textFocused: id => { focused.current = id; reveal(id, id === errorField); },
    textBlurred: id => { if (focused.current === id) focused.current = null; },
  }}>
    <Page footer={footer} scrollRef={scroll} scrollEventThrottle={16}
      onScroll={event => { viewport.current.offset = event.nativeEvent.contentOffset.y; }}
      onLayout={event => {
        viewport.current.height = event.nativeEvent.layout.height;
        const target = focused.current ?? errorField;
        if (target) reveal(target, target === errorField);
      }}>{children}</Page>
  </EntryNavigation.Provider>;
}

export function SavedFeedback() {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), 4000);
    return () => clearTimeout(timer);
  }, []);
  return visible && <View accessibilityLiveRegion="polite"><Copy small tone="muted">Entry saved.</Copy></View>;
}
