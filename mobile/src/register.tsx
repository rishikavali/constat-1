import { useRef, useState, type ComponentProps, type ReactNode } from "react";
import { FlatList, Keyboard, Pressable, StyleSheet, Text, View, useWindowDimensions, type FlatListProps } from "react-native";
import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react-native";
import type { HistoryRange, RegisterRow } from "../shared/contracts";
import { formatDay, formatLongDay } from "./dates";
import { useHistoryScroll } from "./history-scroll";
import type { CursorPage } from "./paged-resource";
import type { useRegisterHistory } from "./register-history";
import { font } from "./typography";
import { Button, Copy, Failure, Group, Loading, PageLayout, SearchInput, Title, ui, useTheme } from "./ui";

export function RegisterHeader({ title, description, control }: {
  title: string; description?: string; control?: ReactNode;
}) {
  const { width, fontScale } = useWindowDimensions();
  const stackControl = !!control && width / fontScale < 270;
  return <View style={[ui.wrap, { alignItems: "flex-start", justifyContent: "space-between" }]}>
    <View style={{ flexGrow: 1, flexBasis: stackControl ? "100%" : 155, minWidth: 0, gap: 2 }}>
      <Title>{title}</Title>
      {!!description && <Copy tone="muted">{description}</Copy>}
    </View>
    {control}
  </View>;
}

export function RegisterSearch({ value, change, label = "Search entries", testID = "register-search", inline }: {
  value: string; change: (text: string) => void; label?: string; testID?: string; inline?: boolean;
}) {
  return <SearchInput testID={testID} value={value} change={change} label={label} placeholder={inline ? label : "Search"}
    floating={!inline} opaque />;
}

export function matchesRegister(row: RegisterRow, search: string) {
  const text = [row.title, row.note, ...Object.values(row.cells)].filter(Boolean).join(" ").toLocaleLowerCase();
  return search.trim().toLocaleLowerCase().split(/\s+/).every(term => text.includes(term));
}

export function DetailLine({ label, value, wide, numeric, testID, status, last }: {
  label: string; value: string; wide?: boolean; numeric?: boolean; testID?: string; status?: boolean; last?: boolean;
}) {
  const color = useTheme();
  const stacked = wide || value.length > 68 || value.includes("\n");
  return <View style={[stacked ? { gap: 2 } : ui.between, styles.detail, { borderColor: color.line }, last && { borderBottomWidth: 0 }]}>
    <Text style={[ui.small, { color: color.muted, flexShrink: 1 }]}>{label}</Text>
    {status ? <View style={{ alignItems: "flex-start", flexShrink: 1 }}><StatusBadge value={value || "—"} testID={testID} /></View>
      : <Text testID={testID} style={[ui.copy, numeric && font.tabular, !stacked && { flexShrink: 1, maxWidth: "64%", textAlign: "right" },
      { color: color.text }]} selectable>
      {value || "—"}
    </Text>}
  </View>;
}

export function StatusBadge({ value, testID }: { value: string; testID?: string }) {
  const color = useTheme();
  const tone = /^(active|present|used|resolved)$/i.test(value) ? color.active
    : /^(absent|overdue)$/i.test(value) ? color.absent : /^(in progress|maintenance)$/i.test(value) ? color.overdue : undefined;
  return <View style={{ flexShrink: 1, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8,
    backgroundColor: tone?.background ?? color.pale }}>
    <Text testID={testID} style={[ui.small, font.semibold, { color: tone?.text ?? color.muted }]}>{value}</Text>
  </View>;
}

type Summary = {
  title: string;
  date?: string;
  supporting?: string;
  supportingIcon?: LucideIcon;
  note?: string;
  value?: string;
  valueDetail?: string;
  status?: boolean;
  secondaryStatus?: string;
  icon?: LucideIcon;
  iconTint?: "active" | "overdue";
};
const pageSize = 20;

export function RegisterLedger<Row extends RegisterRow>({
  heading, valueHeading, rows, summary, onOpen, empty = "No entries recorded for this day.", countLabel = "entry", compact,
}: {
  heading?: string; valueHeading?: string; rows: readonly Row[]; summary: (row: Row) => Summary; onOpen: (row: Row) => void;
  empty?: string; countLabel?: string; compact?: boolean;
}) {
  const color = useTheme();
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages - 1);
  const offset = current * pageSize;
  return <Group raised={!compact} style={{ paddingHorizontal: 12, borderRadius: compact ? 13 : 18 }}>
    {(heading || valueHeading) && <View style={[ui.between, styles.columnHead, { borderColor: color.line }]}>
      <Text style={[ui.label, { color: color.muted, flexShrink: 1 }]}>{heading}</Text>
      <Text style={[ui.label, { color: color.muted, flexShrink: 1, textAlign: "right" }]}>{valueHeading}</Text>
    </View>}
    {rows.slice(offset, offset + pageSize).map((row, index) =>
      <RegisterRowView key={row.id} id={row.id} summary={summary(row)} open={() => onOpen(row)} separated={index > 0} compact={compact} />)}
    {!rows.length && <View style={{ paddingVertical: 14, paddingHorizontal: 4 }}><Copy tone="muted">{empty}</Copy></View>}
    {!!rows.length && (!compact || pages > 1) && <View style={[ui.between, ui.rule, { borderColor: color.line, minHeight: 40, paddingVertical: 4 }]}>
      <Copy tone="muted" small>{rows.length} {rows.length === 1 ? countLabel : countLabel === "entry" ? "entries" : countLabel + "s"}</Copy>
      {pages > 1 && <View style={ui.row}>
        <Button icon={ChevronLeft} accessibilityLabel="Previous page" disabled={current === 0} onPress={() => setPage(current - 1)} />
        <Copy tone="muted" small>{current + 1} of {pages}</Copy>
        <Button icon={ChevronRight} accessibilityLabel="Next page" disabled={current === pages - 1} onPress={() => setPage(current + 1)} />
      </View>}
    </View>}
  </Group>;
}

function RegisterRowView({ id, summary, open, separated, history, stackValue, grouped, compact, leading }: {
  id: string; summary: Summary; open: () => void; separated: boolean; history?: boolean; stackValue?: boolean; grouped?: boolean;
  compact?: boolean; leading?: ReactNode;
}) {
  const color = useTheme();
  const { title, date, supporting, note, value, valueDetail, status, secondaryStatus, icon: Icon, supportingIcon: SupportingIcon, iconTint } = summary;
  const tone = !status || !value ? color.text
    : /overdue/i.test(value) ? color.overdue.text
    : /^(active|resolved|present|used)$/i.test(value) ? color.active.text
    : /^absent$/i.test(value) ? color.absent.text : color.muted;
  const textAlign = stackValue ? "left" : "right";
  const valueText = <Text style={[history ? ui.label : styles.ledgerText, (!history || !status) && font.semibold, font.tabular,
    { color: tone, textAlign }]}>{value}</Text>;
  const primaryAmount = !!value && (compact && status ? <StatusBadge value={value} /> : valueDetail ? <View>
    {valueText}
    <Text style={[ui.small, styles.groupLabel, font.tabular, { color: color.muted, textAlign }]}>{valueDetail}</Text>
  </View> : valueText);
  const amount = secondaryStatus ? <View style={{ gap: 4, alignItems: stackValue ? "flex-start" : "flex-end" }}>
    {primaryAmount}
    <StatusBadge value={secondaryStatus} />
  </View> : primaryAmount;
  return <Pressable testID={"register-row-" + id} accessibilityRole="button"
    onPress={() => { Keyboard.dismiss(); open(); }}
    style={({ pressed }) => [ui.between, styles.row, history && styles.historySpacing, grouped && styles.groupedSpacing, separated && ui.rule,
      { borderColor: color.line, backgroundColor: pressed ? color.hover : "transparent" }]}>
    {leading ?? (Icon && (compact ? <RegisterIcon icon={Icon} tint={iconTint} /> : <Icon color={color.text} size={history ? 18 : 25} strokeWidth={history ? 1.75 : undefined} />))}
    <View style={[styles.identity, history && styles.historyIdentity]}>
      <Text numberOfLines={grouped ? 2 : undefined} style={[history ? ui.label : styles.ledgerTitle, { color: color.text }]}>{title}</Text>
      {!!(date || supporting) && <View style={SupportingIcon && styles.supporting}>
        {SupportingIcon && <SupportingIcon aria-hidden size={13} color={color.muted} />}
        <Text style={[ui.small, grouped && styles.groupLabel, { color: color.muted, flexShrink: 1 }]}>
          {date && <Text style={font.tabular}>{date}</Text>}{date && supporting ? " · " : ""}{supporting}
        </Text>
      </View>}
      {!!note && <Text numberOfLines={2} style={[ui.small, { color: color.muted }]}>{note}</Text>}
      {stackValue && amount}
    </View>
    {!stackValue && amount && <View style={{ minWidth: 0, maxWidth: "44%" }}>{amount}</View>}
    <ChevronRight aria-hidden size={16} color={color.muted} />
  </Pressable>;
}

export function RegisterIcon({ icon: Icon, tint }: { icon: LucideIcon; tint?: "active" | "overdue" }) {
  const color = useTheme();
  const tone = tint ? color[tint] : undefined;
  return <View style={{ width: 34, height: 34, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: tone?.background ?? color.pale }}>
    <Icon aria-hidden size={17} color={tone?.text ?? color.text} />
  </View>;
}

const styles = StyleSheet.create({
  historyRow: { paddingHorizontal: 12, borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth },
  columnHead: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 8, paddingHorizontal: 3, gap: 10 },
  row: { minHeight: 60, paddingVertical: 10, paddingHorizontal: 3, gap: 10, borderRadius: 8 },
  identity: { flex: 1, minWidth: 0, gap: 3 },
  historySpacing: { minHeight: 58, paddingVertical: 9, gap: 9 },
  historyIdentity: { gap: 2 },
  groupedSpacing: { minHeight: 62, borderRadius: 0 },
  groupLabel: { fontSize: 12, lineHeight: 16 },
  supporting: { flexDirection: "row", alignItems: "center", gap: 5 },
  ledgerTitle: { ...font.semibold, fontSize: 17, lineHeight: 23 },
  ledgerText: { fontSize: 16, lineHeight: 23 },
  detail: { borderBottomWidth: StyleSheet.hairlineWidth, minHeight: 44, paddingVertical: 9, alignItems: "flex-start" },
});


export function historySubtitle(range?: HistoryRange) {
  if (!range) return undefined;
  return range.from === range.to ? formatLongDay(range.from) : formatDay(range.from) + " – " + formatDay(range.to);
}

export function HistoryList<Row extends { id: string }>({
  result, visible, top, header, empty, summary, open, search, recordAction, days, compactRows, hideCount, leading,
}: {
  result: ReturnType<typeof useRegisterHistory<Row, CursorPage<Row>>>; top?: ReactNode;
  visible: boolean; header: ReactNode; empty: string; summary: (row: Row) => Summary; open: (row: Row) => void;
  search?: ReactNode; recordAction?: ComponentProps<typeof PageLayout>["recordAction"];
  days?: { date: (row: Row) => string; today: string };
  compactRows?: boolean; hideCount?: boolean;
  leading?: (row: Row, inView: boolean) => ReactNode;
}) {
  const color = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const { data, records, more, hasNewer, hasNewerPage, loadingNewer, newerError, loadingMore, pageError, refreshing } = result;
  const [visibleRows, setVisibleRows] = useState<Set<string>>(() => new Set());
  const onViewableItemsChanged = useRef<NonNullable<FlatListProps<Row>["onViewableItemsChanged"]>>(({ viewableItems }) => {
    setVisibleRows(new Set(viewableItems.map(({ item }) => item.id)));
  }).current;
  const countTestID = data && !result.error && !refreshing && !more && !hasNewer
    ? "register-record-count-" + records.length : undefined;
  const scroll = useHistoryScroll(records, result.scope, result.windowStart, width + ":" + fontScale);
  const newest = () => { scroll.reset(); result.resetWindow(); };
  return <PageLayout header={top} search={search} recordAction={recordAction} pullRefresh={{ ...result, enabled: visible }}
    contentContainerStyle={days || hideCount ? { gap: 0, paddingTop: 0, paddingHorizontal: 20 } : { gap: 0 }}>
    {layout => <FlatList {...layout} key={result.path} ref={scroll.list} testID="register-history-list" style={ui.fill}
      data={records} keyExtractor={row => row.id} windowSize={5} initialNumToRender={8} maxToRenderPerBatch={10}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      onScroll={scroll.onScroll} scrollEventThrottle={16}
      onViewableItemsChanged={leading ? onViewableItemsChanged : undefined}
      onStartReached={visible && hasNewerPage && !newerError ? () => {
        if (!scroll.adjusting.current) result.loadNewer();
      } : undefined} onStartReachedThreshold={0.35}
      onEndReached={visible && more && !pageError ? () => {
        if (!scroll.adjusting.current) result.loadMore();
      } : undefined} onEndReachedThreshold={0.5}
      ListHeaderComponent={<View testID={hideCount ? countTestID : undefined} style={{ gap: 10, paddingBottom: days ? 0 : 12 }}>
        {header}
        {data && !result.seeking && (loadingNewer || !days && !hideCount) && <View testID={days || hideCount ? undefined : countTestID}>
          <Copy tone="muted" small>{loadingNewer ? "Loading newer records…" :
            records.length + (records.length === 1 ? " record" : " records") + (more || hasNewer ? " loaded" : "")}</Copy>
        </View>}
        {newerError && <Failure message={newerError} retry={result.loadNewer} />}
      </View>}
      ListEmptyComponent={data && !result.seeking ? <Group raised style={{ padding: 14 }}><Copy tone="muted">{empty}</Copy></Group> : undefined}
      ListFooterComponent={data && <View style={[ui.stack, { paddingTop: 10 }]}>
        {pageError ? <Failure message={pageError} retry={result.loadMore} /> : loadingMore ? <Loading label="Loading more records…" /> :
          more && <Button testID="history-more" label="Load more records" disabled={refreshing} onPress={result.loadMore} />}
        {hasNewer && <Button kind="text" label="Newest records" onPress={newest} />}
      </View>}
      renderItem={({ item, index }) => {
        const day = days?.date(item);
        const first = index === 0 || !!days && days.date(records[index - 1]) !== day;
        const last = index === records.length - 1 || !!days && days.date(records[index + 1]) !== day;
        const radius = days || hideCount ? 12 : 18;
        return <View onLayout={event => scroll.measure(item.id, event.nativeEvent.layout.height)}>
          {day && first && <Text testID={index === 0 ? countTestID : undefined} accessibilityRole="header" style={[ui.small, font.semibold, styles.groupLabel,
            { color: color.muted, paddingTop: index ? 16 : 0, paddingBottom: 7 }]}>
            {day === days?.today ? "Today · " : ""}{formatDay(day)}
          </Text>}
          <View style={[styles.historyRow, { backgroundColor: color.surface, borderColor: color.line },
            days && { paddingHorizontal: 9, overflow: "hidden" },
            first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopLeftRadius: radius, borderTopRightRadius: radius },
            last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomLeftRadius: radius, borderBottomRightRadius: radius }]}>
            <RegisterRowView history grouped={!!days} compact={compactRows} id={item.id} summary={summary(item)} open={() => open(item)}
              separated={!first} stackValue={width / fontScale < 200} leading={leading?.(item, visible && visibleRows.has(item.id))} />
          </View>
        </View>;
      }} />}
  </PageLayout>;
}
