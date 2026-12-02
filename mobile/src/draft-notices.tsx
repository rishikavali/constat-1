import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import type { MetricGroup, Site } from "../shared/contracts";
import { errorMessage, type MobileApi } from "./client";
import { formatDay } from "./dates";
import type { LocalDraft } from "./draft-model";
import { draftEntryPath, recoverAttendance, recoverEntry } from "./draft-recovery";
import type { DraftStorage, DraftSummary } from "./draft-storage";
import { Button, Copy, Title, ui, useTheme } from "./ui";

export type DraftLaunch = { draft: LocalDraft; saved: boolean };

export function DraftNotices({ api, sites, store, open, compact, heading, refresh = 0, active = true, currentSiteId, accessRevision, findSites }: {
  api: MobileApi; sites: Site[]; store: DraftStorage; open: (launch: DraftLaunch) => void;
  compact?: boolean; heading?: ReactNode; refresh?: number; active?: boolean;
  currentSiteId: string; accessRevision: number; findSites?: () => void;
}) {
  const color = useTheme();
  const [checked, setChecked] = useState<{ revision: number; items: DraftSummary[] }>();
  const items = (checked?.items ?? []).filter(item => item.siteId === currentSiteId || checked?.revision === accessRevision);
  const [warning, setWarning] = useState("");
  const [working, setWorking] = useState("");
  const mounted = useRef(false);
  const visible = useRef(active);
  useEffect(() => { visible.current = active; }, [active]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void store.list().then(async ({ items, warning }) => {
      if (controller.signal.aborted) return;
      if (findSites && items.some(item => !sites.some(site => site.id === item.siteId))) findSites();
      const available = new Map<string, Set<string>>();
      await Promise.all(sites.filter(site => items.some(item => item.siteId === site.id)).map(async site => {
        const data = await api.resources.read<MetricGroup[]>(api.sitePath(site.id, "metrics"), site.id !== currentSiteId).catch(() => []);
        available.set(site.id, new Set(data.flatMap(group => group.metrics.map(metric => metric.id))));
      }));
      if (controller.signal.aborted) return;
      setChecked({ revision: accessRevision, items: items.filter(item => available.get(item.siteId)?.has(item.register ?? item.metric)) });
      if (warning) setWarning("Some unfinished entries couldn’t be read on this device.");
    }).catch(() => {
      if (!controller.signal.aborted) setWarning("Couldn’t check for unfinished entries on this device.");
    });
    return () => controller.abort();
  }, [api, sites, store, refresh, active, currentSiteId, accessRevision, findSites]);

  async function resume(item: DraftSummary) {
    setWorking(item.key);
    setWarning("");
    try {
      const draft = await store.load(item.key).catch(() => {
        throw new Error("Couldn’t read this unfinished entry on this device.");
      });
      if (!draft) throw new Error("This unfinished entry is no longer available.");
      const saved = draft.kind === "attendance" ? await recoverAttendance(api, draft) : await recoverEntry(api, draft);
      if (saved) {
        api.invalidateAfterSave(draft.kind === "attendance" ? api.sitePath(draft.siteId, "attendance", draft.date)
          : draftEntryPath(api, draft, draft.date, draft.id));
        await store.remove(draft.key);
      }
      if (!mounted.current || !visible.current) return;
      open({ draft, saved: !!saved });
    } catch (error) {
      if (mounted.current) setWarning(errorMessage(error));
    } finally {
      if (mounted.current) setWorking("");
    }
  }

  function discard(item: DraftSummary) {
    Alert.alert("Discard unfinished entry?", "The draft and its local attachments will be removed from this device.", [
      { text: "Keep draft", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: () => {
        setWorking(item.key);
        void store.remove(item.key).then(() => setChecked(current => current && ({ ...current, items: current.items.filter(row => row.key !== item.key) })),
          () => setWarning("Couldn’t discard the local draft. Try again.")).finally(() => setWorking(""));
      } },
    ]);
  }

  if (!items.length && !warning) return null;
  return <View style={ui.stack}>
    {items.length > 0 && heading}
    {items.map(item => <View key={item.key} style={[ui.wrap, { backgroundColor: color.surface,
      borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, padding: 12, borderRadius: 16, gap: 8 }]}>
      <View style={{ flexGrow: 1, flexBasis: 155 }}>
        <Title small>{compact ? item.label : "Unfinished entry"}</Title>
        <Copy tone="muted" small>{compact ? formatDay(item.date) :
          [sites.find(site => site.id === item.siteId)?.name, item.label, formatDay(item.date)].filter(Boolean).join(" · ")}</Copy>
      </View>
      <View style={[ui.row, { gap: 0 }]}>
        <Button testID="draft-discard" label="Discard" compact kind="text" subdued disabled={!!working} onPress={() => discard(item)} />
        <Button testID="draft-resume" label={working === item.key ? "Checking…" : "Resume"} compact kind="text" trailingIcon={ChevronRight}
          disabled={!!working} onPress={() => void resume(item)} />
      </View>
    </View>)}
    {!!warning && <View accessibilityLiveRegion="polite"><Copy tone="error">{warning}</Copy></View>}
  </View>;
}
