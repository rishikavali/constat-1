import { useState, type ReactNode } from "react";
import { Keyboard, Pressable, StyleSheet, Text, View } from "react-native";
import { ChevronLeft, ChevronRight, type LucideIcon } from "lucide-react-native";
import type { RegisterRow } from "../shared/contracts";
import { trackingRegisterIcon } from "./tracking-icons";
import { font } from "./typography";
import { Button, Copy, Group, SearchInput, Title, ui, useTheme } from "./ui";

export function RegisterHeader({ title, metric, description, control }: {
  title: string; metric: string; description?: string; control?: ReactNode;
}) {
  return <View style={{ gap: 2 }}>
    <View style={ui.between}>
      <View style={ui.fill}><Title icon={trackingRegisterIcon(metric)}>{title}</Title></View>
      {control}
    </View>
    {!!description && <Copy tone="muted" small>{description}</Copy>}
  </View>;
}

export function RegisterSearch({ value, change, placeholder = "Search entries" }: {
  value: string; change: (text: string) => void; placeholder?: string;
}) {
  return <SearchInput testID="register-search" value={value} change={change} placeholder={placeholder} floating />;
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
  heading, valueHeading, rows, summary, onOpen, empty = "No entries recorded for this day.", countLabel = "entry",
}: {
  heading?: string; valueHeading?: string; rows: readonly Row[]; summary: (row: Row) => Summary; onOpen: (row: Row) => void;
  empty?: string; countLabel?: string;
}) {
  const color = useTheme();
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages - 1);
  const offset = current * pageSize;
  return <Group>
    {(heading || valueHeading) && <View style={[ui.between, styles.columnHead, { borderColor: color.line }]}>
      <Text style={[ui.label, { color: color.muted, flexShrink: 1 }]}>{heading}</Text>
      <Text style={[ui.label, { color: color.muted, flexShrink: 1, textAlign: "right" }]}>{valueHeading}</Text>
    </View>}
    {rows.slice(offset, offset + pageSize).map(row => {
      const { title, supporting, note, value, status, icon: Icon } = summary(row);
      const tone = !status || !value ? color.text
        : /overdue/i.test(value) ? color.overdue.text
        : /^(active|resolved|present|used)$/i.test(value) ? color.active.text
        : /^absent$/i.test(value) ? color.absent.text : color.muted;
      return <Pressable key={row.id} testID={"register-row-" + row.id} accessibilityRole="button"
        onPress={() => { Keyboard.dismiss(); onOpen(row); }}
        style={({ pressed }) => [ui.between, styles.row, { borderColor: color.line, backgroundColor: pressed ? color.hover : color.surface }]}>
        {Icon && <Icon color={color.text} size={23} />}
        <View style={styles.identity}>
          <Text style={[ui.copy, font.semibold, { color: color.text }]}>{title}</Text>
          {!!supporting && <Text numberOfLines={2} style={[ui.small, { color: color.muted }]}>{supporting}</Text>}
          {!!note && <Text numberOfLines={2} style={[ui.small, { color: color.muted }]}>{note}</Text>}
        </View>
        {!!value && <View style={{ minWidth: 0, maxWidth: "44%" }}>
          <Text style={[ui.copy, font.semibold, font.tabular, { color: tone, textAlign: "right" }]}>{value}</Text>
        </View>}
      </Pressable>;
    })}
    {!rows.length && <View style={{ padding: 13 }}><Copy tone="muted">{empty}</Copy></View>}
    {!!rows.length && <View style={[ui.between, { minHeight: 40, paddingHorizontal: 12, paddingVertical: 4 }]}>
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
  columnHead: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 8, paddingHorizontal: 12, gap: 10 },
  row: { minHeight: 53, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 9, paddingHorizontal: 12, gap: 11 },
  identity: { flex: 1, minWidth: 0, gap: 1 },
  detail: { borderBottomWidth: StyleSheet.hairlineWidth, minHeight: 43, paddingVertical: 9, alignItems: "flex-start" },
});
