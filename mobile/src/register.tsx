import { useState, type ReactNode } from "react";
import { Keyboard, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react-native";
import type { HistoryRange, RegisterRow } from "../shared/contracts";
import { formatDay, formatLongDay } from "./dates";
import { font } from "./typography";
import { Button, Copy, Failure, Group, Loading, SearchInput, Title, ui, useTheme } from "./ui";

export function RegisterHeader({ title, description, control }: {
  title: string; metric: string; description?: string; control?: ReactNode;
}) {
  const { width, fontScale } = useWindowDimensions();
  const stackControl = !!control && width / fontScale < 270;
  return <View style={[ui.wrap, { alignItems: "flex-start", justifyContent: "space-between" }]}>
    <View style={{ flexGrow: 1, flexBasis: stackControl ? "100%" : 155, minWidth: 0, gap: 3 }}>
      <Title>{title}</Title>
      {!!description && <Copy tone="muted">{description}</Copy>}
    </View>
    {control}
  </View>;
}

export function RegisterSearch({ value, change, label = "Search entries", testID = "register-search" }: {
  value: string; change: (text: string) => void; label?: string; testID?: string;
}) {
  return <SearchInput testID={testID} value={value} change={change} label={label} placeholder="Search" floating opaque />;
}

export function matchesRegister(row: RegisterRow, search: string) {
  const text = [row.title, row.note, ...Object.values(row.cells)].filter(Boolean).join(" ").toLocaleLowerCase();
  return search.trim().toLocaleLowerCase().split(/\s+/).every(term => text.includes(term));
}

export function DetailLine({ label, value, wide, numeric, testID }: {
  label: string; value: string; wide?: boolean; numeric?: boolean; testID?: string;
}) {
  const color = useTheme();
  const stacked = wide || value.length > 68 || value.includes("\n");
  return <View style={[stacked ? { gap: 2 } : ui.between, styles.detail, { borderColor: color.line }]}>
    <Text style={[ui.small, { color: color.muted, flexShrink: 1 }]}>{label}</Text>
    <Text testID={testID} style={[ui.copy, numeric && font.tabular, !stacked && { flexShrink: 1, maxWidth: "64%", textAlign: "right" },
      { color: color.text }]} selectable>
      {value || "—"}
    </Text>
  </View>;
}

type Summary = {
  title: string;
  supporting?: string;
  note?: string;
  value?: string;
  status?: boolean;
  icon?: LucideIcon;
};
const pageSize = 20;

export function RegisterLedger<Row extends RegisterRow>({
  heading, valueHeading, rows, summary, onOpen, empty = "No entries recorded for this day.", countLabel = "entry", paginated = false,
}: {
  heading?: string; valueHeading?: string; rows: readonly Row[]; summary: (row: Row) => Summary; onOpen: (row: Row) => void;
  empty?: string; countLabel?: string; paginated?: boolean;
}) {
  const color = useTheme();
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages - 1);
  const offset = current * pageSize;
  return <Group raised style={{ paddingHorizontal: 12 }}>
    {(heading || valueHeading) && <View style={[ui.between, styles.columnHead, { borderColor: color.line }]}>
      <Text style={[ui.label, { color: color.muted, flexShrink: 1 }]}>{heading}</Text>
      <Text style={[ui.label, { color: color.muted, flexShrink: 1, textAlign: "right" }]}>{valueHeading}</Text>
    </View>}
    {(paginated ? rows : rows.slice(offset, offset + pageSize)).map((row, index) => {
      const { title, supporting, note, value, status, icon: Icon } = summary(row);
      const tone = !status || !value ? color.text
        : /overdue/i.test(value) ? color.overdue.text
        : /^(active|resolved|present|used)$/i.test(value) ? color.active.text
        : /^absent$/i.test(value) ? color.absent.text : color.muted;
      return <Pressable key={row.id} testID={"register-row-" + row.id} accessibilityRole="button"
        onPress={() => { Keyboard.dismiss(); onOpen(row); }}
        style={({ pressed }) => [ui.between, styles.row, index > 0 && ui.rule, { borderColor: color.line, backgroundColor: pressed ? color.hover : "transparent" }]}>
        {Icon && <Icon color={color.text} size={25} />}
        <View style={styles.identity}>
          <Text style={[ui.copy, font.semibold, { color: color.text, fontSize: 17, lineHeight: 23 }]}>{title}</Text>
          {!!supporting && <Text style={[ui.small, { color: color.muted }]}>{supporting}</Text>}
          {!!note && <Text numberOfLines={2} style={[ui.small, { color: color.muted }]}>{note}</Text>}
        </View>
        {!!value && <View style={{ minWidth: 0, maxWidth: "44%" }}>
          <Text style={[ui.copy, font.semibold, font.tabular, { color: tone, textAlign: "right", fontSize: 16, lineHeight: 23 }]}>{value}</Text>
        </View>}
        <ChevronRight aria-hidden size={16} color={color.muted} />
      </Pressable>;
    })}
    {!rows.length && <View style={{ padding: 13 }}><Copy tone="muted">{empty}</Copy></View>}
    {!paginated && !!rows.length && <View style={[ui.between, ui.rule, { borderColor: color.line, minHeight: 40, paddingVertical: 4 }]}>
      <Copy tone="muted" small>{rows.length} {rows.length === 1 ? countLabel : countLabel === "entry" ? "entries" : countLabel + "s"}</Copy>
      {pages > 1 && <View style={ui.row}>
        <Button icon={ChevronLeft} accessibilityLabel="Previous page" disabled={current === 0} onPress={() => setPage(current - 1)} />
        <Copy tone="muted" small>{current + 1} of {pages}</Copy>
        <Button icon={ChevronRight} accessibilityLabel="Next page" disabled={current === pages - 1} onPress={() => setPage(current + 1)} />
      </View>}
    </View>}
  </Group>;
}

const styles = StyleSheet.create({
  columnHead: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 8, paddingHorizontal: 3, gap: 10 },
  row: { minHeight: 65, paddingVertical: 12, paddingHorizontal: 3, gap: 10, borderRadius: 6 },
  identity: { flex: 1, minWidth: 0, gap: 3 },
  detail: { borderBottomWidth: StyleSheet.hairlineWidth, minHeight: 43, paddingVertical: 9, alignItems: "flex-start" },
});


export function historySubtitle(range?: HistoryRange) {
  if (!range) return undefined;
  return range.from === range.to ? formatLongDay(range.from) : formatDay(range.from) + " – " + formatDay(range.to);
}

export function HistoryCount({ count, more }: { count: number; more?: string }) {
  return <View accessibilityLiveRegion="polite"><Copy tone="muted" small>
    {count} {count === 1 ? "record" : "records"}{more ? " loaded" : ""}
  </Copy></View>;
}

export function HistoryPaging({ more, loadMore, loadingMore, refreshing, pageError }: {
  more?: string; loadMore: () => void; loadingMore: boolean; refreshing: boolean; pageError?: string;
}) {
  if (pageError) return <Failure message={pageError} retry={loadMore} />;
  if (loadingMore) return <Loading label="Loading more records…" />;
  return more ? <Button testID="history-more" label="Load more records" disabled={refreshing} onPress={loadMore} /> : null;
}
