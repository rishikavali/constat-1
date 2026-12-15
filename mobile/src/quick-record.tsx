import { useRef, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import type { QuickRecordChoices, Site } from "../shared/contracts";
import { useResource, type MobileApi } from "./client";
import { formatDay } from "./dates";
import { trackingRegisterIcon } from "./tracking-icons";
import { font } from "./typography";
import { Copy, Failure, Loading, Sheet, ui, useSelectionFeedback, useTheme } from "./ui";

const onSiteActions = [
  { id: "attendance", label: "Daily Attendance" },
  { id: "labour", label: "Labour Count" },
  { id: "daily-machinery-usage", label: "Machinery Usage" },
  { id: "daily-work-notes", label: "Work Diary" },
] as const;

export function onSiteQuickActions(actions: QuickRecordChoices["actions"] = []) {
  return onSiteActions.filter(option => actions.some(action => action.id === option.id));
}

export function QuickRecord({ api, site, day, close, record }: {
  api: MobileApi; site: Site; day: string; close: () => void; record: (id: string) => void;
}) {
  const color = useTheme();
  const feedback = useSelectionFeedback();
  const result = useResource<QuickRecordChoices>(api, api.sitePath(site.id, "quick-record", day), 0, { fresh: true });
  const actions = onSiteQuickActions(result.data?.actions);
  const [visible, setVisible] = useState(true);
  const selection = useRef<string | undefined>(undefined);

  function dismissed() {
    const action = selection.current;
    selection.current = undefined;
    close();
    if (action) record(action);
  }

  function finish(action?: string) {
    selection.current = action;
    if (action) feedback();
    setVisible(false);
    if (Platform.OS !== "ios") requestAnimationFrame(dismissed);
  }

  return <Sheet title="Quick Record" close={() => finish()} closeID="quick-record-close" visible={visible} onDismiss={dismissed}
    context={<>
      <Copy tone="muted" small>{[site.companyName, site.name].filter(Boolean).join(" · ")}</Copy>
      <Copy tone="muted" small>{formatDay(day)}</Copy>
    </>}>
    {result.loading && <Loading label="Checking available actions…" />}
    {result.error && <Failure message={result.error} retry={result.retry} />}
    {result.data && (actions.length ? <View>
      {actions.map(action => {
        const Icon = trackingRegisterIcon(action.id === "daily-work-notes" ? "work" : action.id);
        return <Pressable key={action.id} testID={"quick-action-" + action.id} accessibilityRole="button"
          onPress={() => finish(action.id)} style={({ pressed }) => [ui.row, ui.rule, { minHeight: 56, gap: 10, paddingVertical: 8,
            borderColor: color.line, backgroundColor: pressed ? color.hover : color.surface }]}>
          <View style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: color.pale,
            alignItems: "center", justifyContent: "center" }}>
            <Icon aria-hidden size={17} color={color.text} />
          </View>
          <Text style={[ui.label, font.semibold, ui.fill, { color: color.text }]}>{action.label}</Text>
          <ChevronRight aria-hidden size={16} color={color.text} />
        </Pressable>;
      })}
    </View> : <Copy tone="muted">No recording actions are available for this site and date.</Copy>)}
  </Sheet>;
}
