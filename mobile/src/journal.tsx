import { useCallback, useContext, useRef, useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import type { JournalEntry, JournalPage, Site } from "../shared/contracts";
import { errorMessage, useResource, type MobileApi } from "./client";
import { formatDay } from "./dates";
import { JournalThumbnail } from "./recording-media";
import { trackingRegisterIcon } from "./tracking-icons";
import { font } from "./typography";
import { Button, Copy, DockSpace, Failure, Group, Loading, Title, ui, useTheme } from "./ui";

const DiaryIcon = trackingRegisterIcon("daily-work-notes");

export function JournalCard({ api, site, entry, today, showPhoto, open }: {
  api: MobileApi; site: Site; entry: JournalEntry; today: string; showPhoto: boolean; open: () => void;
}) {
  const color = useTheme();
  const summary = entry.works.trim() || entry.remarks.trim() || "Work Diary";
  const title = summary.split("\n")[0];
  const date = entry.date === today ? "Today" : formatDay(entry.date);
  const caption = [date, entry.photoCount ? entry.photoCount + (entry.photoCount === 1 ? " photo" : " photos") : ""].filter(Boolean).join(" · ");
  return <Group>
    <Pressable testID={"journal-record-" + entry.id} accessibilityRole="button" accessibilityLabel={title + ", " + caption}
      onPress={open} style={({ pressed }) => ({ backgroundColor: pressed ? color.hover : color.surface })}>
      {entry.photo && <JournalThumbnail api={api} site={site} entry={entry} visible={showPhoto} />}
      <View style={[ui.between, { padding: 12, minHeight: 56 }]}>
        {!entry.photo && <DiaryIcon size={22} color={color.muted} />}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={entry.photo ? 2 : 3} style={[ui.copy, font.semibold, { color: color.text }]}>{title}</Text>
          <Copy tone="muted" small>{caption}</Copy>
        </View>
        <ChevronRight size={17} color={color.muted} />
      </View>
    </Pressable>
  </Group>;
}

type Tail = { head: JournalPage; rows: JournalEntry[]; before?: string };
const viewability = { itemVisiblePercentThreshold: 22 };

export function SiteJournal({ api, site, today, enabled, refresh, open }: {
  api: MobileApi; site: Site; today: string; enabled: boolean; refresh: number; open: (entry: JournalEntry) => void;
}) {
  const color = useTheme();
  const dock = useContext(DockSpace);
  const path = api.sitePath(site.id, "journal");
  const result = useResource<JournalPage>(api, path, refresh);
  const [tail, setTail] = useState<Tail>();
  const [error, setError] = useState<{ head: JournalPage; message: string }>();
  const [busy, setBusy] = useState(false);
  const reading = useRef(false);
  const [visible, setVisible] = useState<Set<string>>(() => new Set());
  const onVisible = useCallback(({ viewableItems }: { viewableItems: { item: JournalEntry }[] }) => {
    setVisible(new Set(viewableItems.map(token => token.item.id)));
  }, []);
  const head = result.data;
  const page = head && tail?.head === head ? tail : undefined;
  const entries = head ? page ? [...head.entries, ...page.rows] : head.entries : [];
  const before = page ? page.before : head?.before;
  const pageError = error?.head === head ? error?.message : undefined;

  async function more() {
    if (!enabled || !head || !before || reading.current) return;
    reading.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const next = await api.resources.read<JournalPage>(path + "?before=" + encodeURIComponent(before));
      setTail({ head, rows: [...(page?.rows ?? []), ...next.entries], before: next.before });
    } catch (cause) {
      setError({ head, message: errorMessage(cause) });
    } finally {
      reading.current = false;
      setBusy(false);
    }
  }
  return <FlatList testID="site-journal-list" data={entries} style={{ backgroundColor: color.background }}
    contentContainerStyle={{ padding: 16, paddingBottom: 18 + dock, gap: 12 }} keyExtractor={entry => entry.id}
    initialNumToRender={4} maxToRenderPerBatch={4} windowSize={5}
    onViewableItemsChanged={onVisible} viewabilityConfig={viewability}
    onEndReached={() => { if (!pageError) void more(); }} onEndReachedThreshold={0.5}
    ListHeaderComponent={<Title icon={DiaryIcon}>Site journal</Title>}
    ListEmptyComponent={result.loading ? <Loading label="Loading the site journal…" /> : result.error ?
      <Failure message={result.error} retry={result.retry} /> : <Copy tone="muted">No journal entries for this site.</Copy>}
    ListFooterComponent={pageError ? <Failure message={pageError} retry={() => void more()} /> :
      before ? <Button testID="journal-more" label={busy ? "Loading earlier entries…" : "Load earlier entries"}
        onPress={() => void more()} disabled={busy} /> : undefined}
    renderItem={({ item }) => <JournalCard api={api} site={site} entry={item} today={today}
      showPhoto={enabled && visible.has(item.id)} open={() => open(item)} />} />;
}
