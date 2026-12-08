import { StyleSheet, Text, View } from "react-native";
import { ClipboardList, NotebookText } from "lucide-react-native";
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
export const diaryIcon = NotebookText;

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

export function DiaryRecordDetails({ form }: { form: EntryForm }) {
  const fields = form.details.filter(({ field }) => field.id !== "date");
  const color = useTheme();
  return <>
    <Copy small tone="muted">{formatDay(form.date)}</Copy>
    <Title>Work Diary</Title>
    {!!fields.length && <Group style={styles.card}>
      {fields.map(({ field, value }, index) => <View key={field.id} style={[{ gap: 5 },
        index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: color.line, paddingTop: 10 }]}>
        <Title small>{field.name}</Title>
        <Text testID={"entry-detail-" + field.id} selectable style={[ui.copy, { color: color.text }]}>{displayField(field, value)}</Text>
      </View>)}
    </Group>}
  </>;
}

const styles = StyleSheet.create({
  card: { borderRadius: 13, padding: 12, gap: 7 },
  quantity: { alignItems: "baseline", columnGap: 8 },
});
