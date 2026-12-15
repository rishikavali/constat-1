import { useCallback, useContext, useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { ChevronRight } from "lucide-react-native";
import type { JournalEntry, JournalPage, Site } from "../shared/contracts";
import type { MobileApi } from "./client";
import { formatDay } from "./dates";
import { JournalThumbnail } from "./recording-media";
import { usePagedResource } from "./paged-resource";
import { RegisterIcon } from "./register";
import { font } from "./typography";
import { Button, Copy, DockSpace, Failure, Group, Loading, ReadFailure, refreshControl, Title, ui, useTheme } from "./ui";
import { diaryIcon } from "./work-log";

export function JournalCard({ api, site, entry, today, showPhoto, open, feed }: {
  api: MobileApi; site: Site; entry: JournalEntry; today: string; showPhoto: boolean; open: () => void; feed?: boolean;
}) {
  const color = useTheme();
  const summary = entry.works.trim() || entry.remarks.trim() || "Work Diary";
  const title = summary.split("\n")[0];
  const date = !feed && entry.date === today ? "Today" : formatDay(entry.date);
  const caption = [date, entry.photoCount ? entry.photoCount + (entry.photoCount === 1 ? " photo" : " photos") : ""].filter(Boolean).join(" · ");
  const DiaryIcon = diaryIcon;
  return <Group raised={!feed} style={feed && { borderRadius: 13 }}>
    <Pressable testID={"journal-record-" + entry.id} accessibilityRole="button"
      accessibilityLabel={[!feed && "View diary entry", title, caption].filter(Boolean).join(", ")}
      onPress={open} style={({ pressed }) => ({ backgroundColor: pressed ? color.hover : color.surface })}>
      {entry.photo && <JournalThumbnail api={api} site={site} entry={entry} visible={showPhoto} feed={feed} />}
      <View style={[ui.between, feed ? { padding: 12, minHeight: 64 } : { padding: 10, minHeight: 56 }]}>
        {!entry.photo && (feed ? <RegisterIcon icon={DiaryIcon} /> : <DiaryIcon aria-hidden size={22} color={color.muted} />)}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={entry.photo ? 2 : 3} style={[ui.copy, font.semibold, { color: color.text }]}>{title}</Text>
          <Copy tone="muted" small>{caption}</Copy>
          {!feed && <Text style={[ui.small, font.semibold, { color: color.text }]}>View diary entry</Text>}
        </View>
        <ChevronRight aria-hidden size={16} color={color.muted} />
      </View>
    </Pressable>
  </Group>;
}

const journalPage = (data: JournalPage) => ({ records: data.entries, next: data.before });
const viewability = { itemVisiblePercentThreshold: 22 };

export function SiteJournal({ api, site, today, enabled, active, refresh, open }: {
  api: MobileApi; site: Site; today: string; enabled: boolean; active: boolean; refresh: number; open: (entry: JournalEntry) => void;
}) {
  const color = useTheme();
  const dock = useContext(DockSpace);
  const path = api.sitePath(site.id, "journal");
  const result = usePagedResource(api, path, refresh, enabled, journalPage, { active });
  const [visible, setVisible] = useState<Set<string>>(() => new Set());
  const onVisible = useCallback(({ viewableItems }: { viewableItems: { item: JournalEntry }[] }) => {
    setVisible(new Set(viewableItems.map(token => token.item.id)));
  }, []);
  return <FlatList testID="site-journal-list" data={result.records} style={{ backgroundColor: color.background }}
    contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: 18 + dock, gap: 12 }} keyExtractor={entry => entry.id}
    initialNumToRender={4} maxToRenderPerBatch={4} windowSize={5}
    refreshControl={refreshControl({ ...result, enabled: active }, color)}
    onViewableItemsChanged={onVisible} viewabilityConfig={viewability}
    onEndReached={() => { if (!result.pageError) result.loadMore(); }} onEndReachedThreshold={0.5}
    ListHeaderComponent={<View style={ui.stack}>
      <Title>Site journal</Title>
      <ReadFailure {...result} />
    </View>}
    ListEmptyComponent={result.loading ? <Loading label="Loading the site journal…" /> : result.data &&
      <Copy tone="muted">No journal entries for this site.</Copy>}
    ListFooterComponent={result.pageError ? <Failure message={result.pageError} retry={result.loadMore} /> :
      result.more ? <Button testID="journal-more" label={result.loadingMore ? "Loading earlier entries…" : "Load earlier entries"}
        onPress={result.loadMore} disabled={result.loadingMore || result.refreshing} /> : undefined}
    renderItem={({ item }) => <JournalCard api={api} site={site} entry={item} today={today} feed
      showPhoto={active && visible.has(item.id)} open={() => open(item)} />} />;
}
