import type { ReactNode } from "react";
import { View, useWindowDimensions } from "react-native";
import { Package } from "lucide-react-native";
import type { EntryForm, Field } from "../shared/contracts";
import { formatDay } from "./dates";
import { displayField } from "./fields";
import { DetailLine, StatusBadge } from "./register";
import { Button, Copy, Group, Title, ui, useTheme } from "./ui";

export const storeIcon = Package;

export function StoresTabs({ inventory, change }: { inventory: boolean; change: (inventory: boolean) => void }) {
  const color = useTheme();
  return <Group style={[ui.row, { padding: 3, gap: 4, borderRadius: 13, backgroundColor: color.pale }]}>
    <Button testID="stores-usage" label="Daily usage" kind="text" segment selected={!inventory} flex onPress={() => change(false)} />
    <Button testID="stores-inventory" label="Inventory" kind="text" segment selected={inventory} flex onPress={() => change(true)} />
  </Group>;
}

const issueFields = ["status", "title", "description", "assignedTo", "targetResolutionDate", "resolutionNotes"];
const storeFields = ["storeItemId", "used"];
const card = { padding: 12, gap: 10, borderRadius: 13 };

export function operationFieldOrder(fields: readonly Field[], issue: boolean) {
  const ids = issue ? issueFields : storeFields;
  return [...ids.flatMap(id => fields.filter(field => field.id === id)), ...fields.filter(field => !ids.includes(field.id))];
}

export function OperationFields({ date, fields, issue, render }: {
  date: ReactNode; fields: readonly Field[]; issue: boolean; render: (field: Field) => ReactNode;
}) {
  const { width, fontScale } = useWindowDimensions();
  const sideBySide = width / fontScale >= 355;
  const column = sideBySide ? { flex: 1, minWidth: 0 } : undefined;
  const field = (id: string) => {
    const match = fields.find(field => field.id === id);
    return match && render(match);
  };
  const pair = (first: ReactNode, second: ReactNode, id: string) => {
    if (!first || !second) return first || second;
    return <View testID={id} style={sideBySide ? [ui.row, { alignItems: "flex-start" }] : { gap: 10 }}>
      <View style={column}>{first}</View>
      <View style={column}>{second}</View>
    </View>;
  };
  const extras = fields.filter(field => !(issue ? issueFields : storeFields).includes(field.id));
  const resolution = issue && field("resolutionNotes");
  const assignment = issue && pair(field("assignedTo"), field("targetResolutionDate"), "issue-assignment-pair");
  const description = issue ? fields.filter(field => ["title", "description"].includes(field.id)) : [];
  const usage = !issue && field("used");
  return <>
    <Group style={card}>
      {issue ? pair(date, field("status"), "issue-date-status-pair") : <>
        {date}
        {field("storeItemId")}
      </>}
    </Group>
    {!!description.length && <Group style={card}>{description.map(render)}</Group>}
    {assignment && <Group style={card}>{assignment}</Group>}
    {resolution && <Group style={card}>{resolution}</Group>}
    {usage && <Group style={card}>{usage}</Group>}
    {!!extras.length && <Group style={card}>{extras.map(render)}</Group>}
  </>;
}

export function OperationDetails({ form, issue, name }: { form: EntryForm; issue: boolean; name: string }) {
  const color = useTheme();
  const description = issue && form.details.find(({ field }) => field.id === "description");
  const resolution = issue && form.details.find(({ field }) => field.id === "resolutionNotes");
  const status = issue && form.details.find(({ field }) => field.id === "status");
  const rows = form.details.filter(({ field }) => !["date", ...(issue ?
    ["title", "description", "status", "resolutionNotes"] : ["storeItemId"])].includes(field.id));
  const block = ({ field, value }: EntryForm["details"][number], resolved = false) => <Group style={[card, resolved && {
    backgroundColor: color.active.background, borderColor: color.active.border,
  }]}>
    <Title small>{field.id === "description" ? "Details" : field.name}</Title>
    <Copy>{displayField(field, value)}</Copy>
  </Group>;
  return <>
    <Title>{name}</Title>
    {issue && <Group style={card}>
      <View style={[ui.wrap, { justifyContent: "space-between" }]}>
        {status && <StatusBadge value={displayField(status.field, status.value)} testID="entry-detail-status" />}
        <Copy small tone="muted">{formatDay(form.date)}</Copy>
      </View>
    </Group>}
    {description && block(description)}
    {(!issue || rows.length > 0) && <Group style={{ paddingHorizontal: 12, borderRadius: 13 }}>
      {!issue && <DetailLine label="Date" value={formatDay(form.date)} last={!rows.length} />}
      {rows.map(({ field, value }, index) => <DetailLine key={field.id} label={field.name}
        value={[displayField(field, value), field.unit].filter(Boolean).join(" ")} numeric={field.dataType === "number"}
        status={!issue && field.id === "used"} wide={field.multiline}
        testID={"entry-detail-" + field.id} last={index === rows.length - 1} />)}
    </Group>}
    {resolution && block(resolution, !!status && status.value === "Resolved")}
  </>;
}
