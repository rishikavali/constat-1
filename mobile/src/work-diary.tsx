import { Pressable, Text, View } from "react-native";
import { ChevronRight, Images } from "lucide-react-native";
import type { JournalEntry, Site } from "../shared/contracts";
import type { MobileApi } from "./client";
import { DiaryThumbnail } from "./recording-media";
import { font } from "./typography";
import { Copy, ui, useTheme } from "./ui";

export function DiaryPreview({ api, site, entry, enabled, open }: {
  api: MobileApi; site: Site; entry: JournalEntry; enabled: boolean; open: () => void;
}) {
  const color = useTheme();
  const [title, supporting] = (entry.works.trim() || entry.remarks.trim() || "Work Diary").split("\n").map(line => line.trim()).filter(Boolean);
  const count = entry.photoCount;
  const photos = count ? count + (count === 1 ? " photo" : " photos") : undefined;
  return <Pressable testID={"on-site-diary-" + entry.id} accessibilityRole="button"
    accessibilityLabel={["View diary entry", title, supporting, photos].filter(Boolean).join(", ")}
    style={({ pressed }) => [ui.row, { paddingVertical: 3, borderRadius: 8, backgroundColor: pressed ? color.hover : color.surface }]}
    onPress={open}>
    <View style={[ui.fill, { minWidth: 0, gap: 3 }]}>
      <Text numberOfLines={1} style={[ui.label, font.semibold, { color: color.text }]}>{title}</Text>
      {!!supporting && <Text numberOfLines={1} style={[ui.small, { color: color.muted }]}>{supporting}</Text>}
      <View style={[ui.wrap, { gap: 5, marginTop: 3 }]}>
        {!!photos && <><Images aria-hidden size={14} color={color.muted} /><Copy small>{photos} · </Copy></>}
        <Text style={[ui.small, font.semibold, { color: color.text }]}>View diary entry</Text>
        <ChevronRight aria-hidden size={14} color={color.muted} />
      </View>
    </View>
    {entry.photo && <DiaryThumbnail api={api} site={site} entry={entry} enabled={enabled} size="preview" />}
  </Pressable>;
}
