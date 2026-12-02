import { useRef, useState } from "react";
import { Platform, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import type { QuickRecordChoices, Site } from "../shared/contracts";
import { useResource, type MobileApi } from "./client";
import { formatDay } from "./dates";
import { trackingRegisterIcon } from "./tracking-icons";
import { Button, Copy, Failure, Loading, Sheet, ui, useSelectionFeedback, useTheme } from "./ui";

export function QuickRecord({ api, site, day, close, record }: {
  api: MobileApi; site: Site; day: string; close: () => void; record: (id: string) => void;
}) {
  const color = useTheme();
  const feedback = useSelectionFeedback();
  const result = useResource<QuickRecordChoices>(api, api.sitePath(site.id, "quick-record", day), 0, { fresh: true });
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

  return <Sheet title="Quick Record" close={() => finish()} closeID="quick-record-close" visible={visible} onDismiss={dismissed}>
    <View style={{ gap: 2, paddingBottom: 6 }}>
      <Copy tone="muted" small>{site.name}</Copy>
      <Copy tone="muted" small>{formatDay(day)}</Copy>
    </View>
    {result.loading && <Loading label="Checking available actions…" />}
    {result.error && <Failure message={result.error} retry={result.retry} />}
    {result.data && (result.data.actions.length ? <View>
      {result.data.actions.map((action, index) => <View key={action.id}
        style={[{ paddingVertical: 4 }, index > 0 && ui.rule, { borderColor: color.line }]}>
        <Button testID={"quick-action-" + action.id} label={action.label} icon={trackingRegisterIcon(action.id)} kind="text" leading
          trailingIcon={ChevronRight} onPress={() => finish(action.id)} />
      </View>)}
    </View> : <Copy tone="muted">No recording actions are available for this site and date.</Copy>)}
  </Sheet>;
}
