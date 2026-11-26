import { useMemo, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { ChevronRight, ClipboardCheck, Coins, Construction, FileText, Fuel, Layers, TriangleAlert } from "lucide-react-native";
import type { MaterialMovement, QuickRecordChoices, Site } from "../shared/contracts";
import { useResource, type MobileApi } from "./client";
import { DraftNotices, type DraftLaunch } from "./draft-notices";
import type { DraftStorage } from "./draft-storage";
import { formatDay } from "./dates";
import { Button, Copy, Failure, Group, Loading, Sheet, Title, ui, useSelectionFeedback, useTheme } from "./ui";

const icons = { attendance: ClipboardCheck, "work-log": FileText, accounts: Coins, "daily-machinery-usage": Construction,
  diesel: Fuel, issues: TriangleAlert };

export function QuickRecord({ api, site, day, store, close, record, resume }: {
  api: MobileApi; site: Site; day: string; store: DraftStorage; close: () => void;
  record: (id: string, movement?: MaterialMovement) => void; resume: (launch: DraftLaunch) => void;
}) {
  const color = useTheme();
  const feedback = useSelectionFeedback();
  const result = useResource<QuickRecordChoices>(api, api.sitePath(site.id, "quick-record", day), 0, { fresh: true });
  const [movement, chooseMovement] = useState<MaterialMovement>();
  const [visible, setVisible] = useState(true);
  const afterDismiss = useRef<(() => void) | undefined>(undefined);
  const sites = useMemo(() => [site], [site]);

  function dismissed() {
    const action = afterDismiss.current;
    afterDismiss.current = undefined;
    close();
    action?.();
  }
  function finish(action?: () => void) {
    afterDismiss.current = action;
    if (action) feedback();
    setVisible(false);
    if (Platform.OS !== "ios") requestAnimationFrame(dismissed);
  }
  return <Sheet title={movement ? "Choose material" : "Quick Record"} close={() => finish()} closeID="quick-record-close"
    visible={visible} onDismiss={dismissed}>
    <Copy tone="muted" small>{site.name} · {formatDay(day)}</Copy>
    {movement ? <>
      <Button label="All actions" kind="text" leading onPress={() => chooseMovement(undefined)} />
      <Group>{result.data?.materials.map(item => <View key={item.id} style={[ui.rule, { borderColor: color.line, paddingHorizontal: 10 }]}>
        <Button testID={"quick-material-" + item.id} label={item.label} icon={Layers} kind="text" leading trailingIcon={ChevronRight}
          onPress={() => finish(() => record(item.id, movement))} />
      </View>)}</Group>
    </> : <>
      {result.loading && <Loading label="Checking available actions…" />}
      {result.error && <Failure message={result.error} retry={result.retry} />}
      {result.data && (result.data.actions.length || result.data.materials.length ? <Group>
        {result.data.actions.map(action => <View key={action.id} style={[ui.rule, { borderColor: color.line, paddingHorizontal: 10 }]}>
          <Button testID={"quick-action-" + action.id} label={action.label} icon={icons[action.id]} kind="text" leading
            trailingIcon={ChevronRight} onPress={() => finish(() => record(action.id))} />
        </View>)}
        {result.data.materials.length > 0 && (["Received", "Consumed"] as const).map(type => <View key={type}
          style={[ui.rule, { borderColor: color.line, paddingHorizontal: 10 }]}>
          <Button testID={"quick-action-" + type.toLowerCase()} label={"Material " + type.toLowerCase()} icon={Layers}
            kind="text" leading trailingIcon={ChevronRight} onPress={() => chooseMovement(type)} />
        </View>)}
      </Group> : <Copy tone="muted">No recording actions are available for this site and date.</Copy>)}
      <DraftNotices api={api} sites={sites} store={store} open={launch => finish(() => resume(launch))} compact
        heading={<Title small>Unfinished drafts</Title>} />
    </>}
  </Sheet>;
}
