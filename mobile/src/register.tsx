import { useState, type ReactNode } from "react";
import { Keyboard, Pressable, ScrollView, Text, View } from "react-native";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import type { RegisterColumn, RegisterRow } from "../shared/contracts";
import { Button, Copy, SearchInput, Title, ui, useTheme } from "./ui";

const registerDescriptions: Record<string, string> = {
  machinery: "Manage the machines available at this site.",
  employees: "Manage technical and non-technical employees at this site.",
  "machinery-usage": "View and record machine usage for this site.",
  diesel: "View and record diesel entries for this site.",
  attendance: "Review and mark attendance for your site team.",
  accounts: "Record and review site expenses.",
  "work-log": "View and record quantities for this site’s work items.",
  "daily-work-notes": "Record the works completed on this date.",
  issues: "Report site problems and keep their resolution up to date.",
  stores: "View store items and record their daily usage.",
  labour: "View and record daily labour count for this site.",
};

export function RegisterHeader({ title, metric, description, control }: {
  title: string; metric: string; description?: string; control?: ReactNode;
}) {
  const color = useTheme();
  return <View style={[ui.between, { alignItems: "flex-start" }]}>
    <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
      <View style={[ui.wrap, { gap: 6 }]}>
        <Title>{title}</Title>
        <Text style={[ui.label, { fontSize: 12, lineHeight: 16, color: color.muted, borderColor: color.frame,
          borderRadius: 5, borderWidth: 1, paddingHorizontal: 7, paddingVertical: 2 }]}>Records</Text>
      </View>
      <Copy tone="muted">{registerDescriptions[metric] || description || "View site records."}</Copy>
    </View>
    {control}
  </View>;
}

export function RegisterToolbar({ value, change, placeholder = "Search records…", action }: {
  value: string; change: (text: string) => void; placeholder?: string; action?: ReactNode;
}) {
  return <View style={ui.wrap}>
    <View style={{ flexGrow: 1, flexBasis: 155, maxWidth: action ? 320 : undefined }}>
      <SearchInput testID="register-search" value={value} change={change} placeholder={placeholder} />
    </View>
    {action}
  </View>;
}

export function matchesRegister(row: RegisterRow, search: string) {
  const text = [row.title, row.note, ...Object.values(row.cells)].filter(Boolean).join(" ").toLocaleLowerCase();
  return search.trim().toLocaleLowerCase().split(/\s+/).every(term => text.includes(term));
}

const serialColumn: RegisterColumn = { key: "serial", label: "Sl. No.", width: 68, singleLine: true };
const pageSize = 20;

function Status({ value }: { value: string }) {
  const color = useTheme();
  const active = /^(active|resolved|present|used)$/i.test(value);
  const palette = /overdue/i.test(value) ? color.overdue : active ? color.active : null;
  if (!palette) return <Copy tone="muted">{value}</Copy>;
  return <View style={[ui.row, { alignSelf: "flex-start", gap: 5, borderRadius: 5, borderWidth: 1,
    borderColor: palette.border, backgroundColor: palette.background, paddingHorizontal: 6 }]}>
    {active && <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: color.active.dot }} />}
    <Text style={[ui.small, { color: palette.text }]}>{value}</Text>
  </View>;
}

export function RegisterTable<Row extends RegisterRow>({
  columns, rows, onOpen, serial = true, empty = "No entries recorded for this day.", countLabel = "record",
}: {
  columns: readonly RegisterColumn[]; rows: readonly Row[]; onOpen: (row: Row) => void;
  serial?: boolean; empty?: string; countLabel?: string;
}) {
  const color = useTheme();
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pages - 1);
  const offset = current * pageSize;
  const tableColumns = serial ? [serialColumn, ...columns] : columns;
  const minimumWidth = tableColumns.reduce((total, column) => total + column.width, 0);
  const tableWidth = Math.max(minimumWidth, width - 2);
  const rowStyle = {
    flexDirection: "row" as const, minHeight: 40, borderBottomWidth: 1, borderColor: color.line,
  };
  const cell = (column: RegisterColumn, value: string, header = false, note?: string) =>
    <View key={column.key} style={{
      width: column.width + (tableWidth - minimumWidth) * column.width / minimumWidth,
      paddingHorizontal: 10, paddingVertical: 8, justifyContent: "center",
    }}>
      {column.status && !header ? <Status value={value} /> : <Text numberOfLines={column.singleLine ? 1 : header ? undefined : 2}
        accessibilityRole={header ? "header" : undefined}
        style={[ui.copy, { color: !header && column.key === "serial" ? color.muted : color.text,
          fontWeight: header || column.primary ? "700" : "400", textAlign: column.numeric ? "right" : "left",
          fontVariant: column.numeric ? ["tabular-nums"] : undefined }]}>{value}</Text>}
      {!!note && <Text numberOfLines={2} style={[ui.small, { color: color.muted }]}>{note}</Text>}
    </View>;

  return <View onLayout={event => setWidth(event.nativeEvent.layout.width)}
    style={{ minWidth: 0, maxWidth: "100%", borderWidth: 1, borderColor: color.frame, borderRadius: 10, overflow: "hidden" }}>
    <ScrollView testID="register-scroll" horizontal nestedScrollEnabled directionalLockEnabled keyboardShouldPersistTaps="handled"
      style={{ maxWidth: "100%" }} accessibilityLabel="Register columns">
      <View style={{ width: tableWidth }}>
        <View style={[rowStyle, { backgroundColor: color.mode === "light" ? color.pale : color.surface }]}>
          {tableColumns.map(column => cell(column, column.label, true))}
        </View>
        {rows.slice(offset, offset + pageSize).map((row, index) =>
          <Pressable key={row.id} testID={"register-row-" + row.id} accessibilityRole="button" onPress={() => { Keyboard.dismiss(); onOpen(row); }}
            style={({ pressed }) => [rowStyle, { minHeight: 44, backgroundColor: pressed ? color.hover : color.background }]}>
            {tableColumns.map(column => cell(column,
              column.key === "serial" ? String(offset + index + 1) : row.cells[column.key] || "—",
              false, column.primary ? row.note : undefined))}
          </Pressable>)}
      </View>
    </ScrollView>
    {!rows.length && <View style={{ padding: 12 }}><Copy tone="muted">{empty}</Copy></View>}
    <View style={[ui.between, { minHeight: 36, paddingVertical: 4, paddingHorizontal: 10 }]}>
      <Copy tone="muted">{rows.length} {countLabel}{rows.length === 1 ? "" : "s"}</Copy>
      {pages > 1 && <View style={ui.row}>
        <Button icon={ChevronLeft} accessibilityLabel="Previous page" disabled={current === 0} onPress={() => setPage(current - 1)} />
        <Copy tone="muted" small>{current + 1} of {pages}</Copy>
        <Button icon={ChevronRight} accessibilityLabel="Next page" disabled={current === pages - 1} onPress={() => setPage(current + 1)} />
      </View>}
    </View>
  </View>;
}

export function WorkspaceFootnote() {
  const color = useTheme();
  return <Text style={{ marginTop: 12, fontSize: 9, lineHeight: 14, color: color.subtle }}>
    ConStat · Construction Operations Tracker
  </Text>;
}
