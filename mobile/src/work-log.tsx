import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { CalendarDays, ClipboardList, NotebookPen } from "lucide-react-native";
import type { EntryForm, Site } from "../shared/contracts";
import { formatDay } from "./dates";
import { displayField } from "./fields";
import { DetailLine, RegisterIcon } from "./register";
import { font } from "./typography";
import { Copy, Group, Title, ui, useTheme } from "./ui";
import { canShowWorkValues } from "./work-value-access";

const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 });
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 });
export const workItemIcon = ClipboardList;
export const diaryIcon = NotebookPen;

export function WorkItemCard({ name }: { name: string }) {
  return <Group style={styles.card}>
    <View style={ui.row}>
      <RegisterIcon icon={workItemIcon} />
      <View style={ui.fill}>
        <Copy small tone="muted">Work item</Copy>
        <Title small>{name}</Title>
      </View>
    </View>
  </Group>;
}

export function WorkRecordDetails({ form, site, editing }: { form: EntryForm; site: Site; editing: boolean }) {
  const color = useTheme();
  const find = (id: string) => form.details.find(({ field }) => field.id === id);
  const quantity = find("work_sheet_quantity") ?? find("quantity");
  const remarks = find("work_sheet_remarks") ?? find("remarks");
  const unit = quantity?.field.unit || find("unit")?.value;
  const value = !editing && canShowWorkValues(site) ? form.individualValue : undefined;
  const name = find("description")?.value || form.label;
  return <>
    <Copy small tone="muted">{formatDay(form.date)}</Copy>
    <Title>{name}</Title>
    {quantity && <Group style={styles.card}>
      <Copy small tone="muted">Quantity executed</Copy>
      <View style={[ui.wrap, styles.quantity]}>
        <Text testID={"entry-detail-" + quantity.field.id} selectable
          style={[font.bold, font.tabular, { color: color.text, fontSize: 42 }]}>
          {Number.isFinite(Number(quantity.value)) ? number.format(Number(quantity.value)) : quantity.value}
        </Text>
        {!!unit && <Text style={[font.semibold, { color: color.muted, fontSize: 16 }]}>{unit}</Text>}
      </View>
    </Group>}
    {value && <Group style={styles.card}>
      <Title small>Work value</Title>
      <DetailLine label={"Rate per " + value.unit} value={money.format(value.rate)} numeric />
      <DetailLine label="Entry value" value={money.format(value.value)} numeric last />
    </Group>}
    {remarks && <Group style={styles.card}>
      <Title small>{remarks.field.name}</Title>
      <Copy>{displayField(remarks.field, remarks.value)}</Copy>
    </Group>}
  </>;
}

export function DiaryRecordDetails({ form, action, photos }: { form: EntryForm; action?: ReactNode; photos?: ReactNode }) {
  const fields = form.details.filter(({ field, value }) => field.id !== "date" && (field.id !== "remarks" || value.trim()));
  const color = useTheme();
  return <>
    <View style={[ui.wrap, { justifyContent: "space-between" }]}><Title>Work Diary</Title>{action}</View>
    <View style={[ui.row, { gap: 7 }]}><CalendarDays aria-hidden size={15} color={color.muted} />
      <Copy small tone="muted">{formatDay(form.date)}</Copy>
    </View>
    {(fields.length > 0 || !!photos) && <Group style={[styles.card, { gap: 12 }]}>
      {fields.map(({ field, value }, index) => {
        const text = displayField(field, value);
        const lines = field.id === "works" ? text.split("\n").map(line => line.trim()).filter(Boolean) : [];
        return <View key={field.id} style={[{ gap: 6 },
          index > 0 && [ui.rule, { borderColor: color.line, paddingTop: 10 }]]}>
          <Text style={[ui.small, font.semibold, { color: color.muted }]}>{field.name}</Text>
          <Text testID={"entry-detail-" + field.id} selectable style={[ui.copy, { color: color.text }]}>
            {lines.length > 1 ? lines.map(line => "•  " + line).join("\n") : text}
          </Text>
        </View>;
      })}
      {photos && <View style={fields.length ? [ui.rule, { borderColor: color.line, paddingTop: 10 }] : undefined}>
        {photos}
      </View>}
    </Group>}
  </>;
}

const styles = StyleSheet.create({
  card: { borderRadius: 13, padding: 12, gap: 7 },
  quantity: { alignItems: "baseline", columnGap: 8 },
});
