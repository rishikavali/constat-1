import type { ReactNode } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { ChevronRight, Download, Lock, Upload } from "lucide-react-native";
import type { EntryForm, Field, MaterialMovement, RecordRow } from "../shared/contracts";
import { formatDay } from "./dates";
import { displayField } from "./fields";
import { DetailLine, RegisterIcon } from "./register";
import { font } from "./typography";
import { Copy, Group, Sheet, Title, ui, useTheme } from "./ui";

const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 6 });
const movements = {
  Received: { icon: Download, tint: "active", sign: "+", description: "Material delivered to the site", id: "register-receive" },
  Consumed: { icon: Upload, tint: "overdue", sign: "−", description: "Material used on the site", id: "register-consume" },
} as const;
const card = { padding: 13, borderRadius: 12, gap: 9 };

export function isBuiltInMaterial(metric: string) {
  return ["steel", "cement", "fine-aggregate", "coarse-aggregate"].includes(metric);
}

function isMovement(value: string | undefined): value is MaterialMovement {
  return value === "Received" || value === "Consumed";
}

export function materialSummary(row: RecordRow) {
  const title = row.cells.type;
  if (!isMovement(title)) return undefined;
  const { icon, tint: iconTint, sign } = movements[title];
  return { title, icon, iconTint, supporting: title === "Received" ? row.detail : undefined, value: row.value && sign + row.value };
}

export function MaterialMovementSheet({ label, day, select, close }: {
  label: string; day: string; select: (movement: MaterialMovement) => void; close: () => void;
}) {
  const color = useTheme();
  return <Sheet title="Record movement" prominent close={close}
    context={<Copy small tone="muted">{label} · {formatDay(day)}</Copy>}>
    <Group style={{ paddingHorizontal: 10, borderRadius: 12 }}>
      {(["Received", "Consumed"] as const).map((movement, index) => {
        const { icon, tint, description, id } = movements[movement];
        return <Pressable key={movement} testID={id} accessibilityRole="button" onPress={() => select(movement)}
          style={({ pressed }) => [ui.row, index > 0 && ui.rule, { minHeight: 62, paddingVertical: 9, borderColor: color.line,
            backgroundColor: pressed ? color.hover : color.surface }]}>
          <RegisterIcon icon={icon} tint={tint} />
          <View style={ui.fill}>
            <Text style={[ui.label, font.semibold, { color: color.text }]}>{movement}</Text>
            <Copy small tone="muted">{description}</Copy>
          </View>
          <ChevronRight aria-hidden size={16} color={color.muted} />
        </Pressable>;
      })}
    </Group>
  </Sheet>;
}

export function MaterialDetails({ form }: { form: EntryForm }) {
  const color = useTheme();
  const move = form.details.find(({ field }) => field.id === "type");
  const quantity = form.details.find(({ field }) => field.id === "quantity");
  const details = form.details.filter(({ field }) => !["type", "date", "quantity"].includes(field.id));
  const visual = isMovement(move?.value) ? movements[move.value] : undefined;
  const amount = quantity && (Number.isFinite(Number(quantity.value)) ? number.format(Number(quantity.value)) : displayField(quantity.field, quantity.value));
  return <>
    <Title>{form.label}</Title>
    <Group style={card}>
      <View style={[ui.wrap, { justifyContent: "space-between" }]}>
        <View style={[ui.row, { flexShrink: 1 }]}>
          {visual && <RegisterIcon icon={visual.icon} tint={visual.tint} />}
          <Text style={[ui.label, font.semibold, { color: color.text, flexShrink: 1 }]}>{move ? displayField(move.field, move.value) : "Movement"}</Text>
        </View>
        <Copy small tone="muted">{formatDay(form.date)}</Copy>
      </View>
      {quantity && <View style={[ui.wrap, { alignItems: "baseline" }]}>
        <Text testID="entry-detail-quantity" selectable style={[font.bold, font.tabular, { color: color.text, fontSize: 40, lineHeight: 47 }]}>{amount}</Text>
        {!!quantity.field.unit && <Text testID="material-detail-unit" style={[ui.label, font.semibold, { color: color.muted }]}>{quantity.field.unit}</Text>}
      </View>}
    </Group>
    {!!details.length && <Group style={{ paddingHorizontal: 12, borderRadius: 12 }}>
      {details.map(({ field, value }, index) => <DetailLine key={field.id} label={field.name}
        value={[displayField(field, value), field.unit].filter(Boolean).join(" ")} numeric={field.dataType === "number"}
        testID={"entry-detail-" + field.id} last={index === details.length - 1} />)}
    </Group>}
    {form.notice && <Group style={card}>
      <View style={[ui.row, { alignItems: "flex-start" }]}>
        <Lock aria-hidden size={15} color={color.muted} style={{ marginTop: 2 }} />
        <View style={ui.fill}><Copy small tone="muted">{form.notice}</Copy></View>
      </View>
    </Group>}
  </>;
}

export function materialFieldLayout(fields: readonly Field[]) {
  const movement = fields.find(field => field.id === "type");
  const quantity = fields.find(field => field.id === "quantity");
  const delivery = fields.filter(field => ["supplier", "vehicle", "reference"].includes(field.id) ||
    (field.showIf?.id === "type" && field.showIf.value === "Received"));
  const supplier = delivery.find(field => field.id === "supplier");
  const vehicle = delivery.find(field => field.id === "vehicle");
  const other = fields.filter(field => field !== movement && field !== quantity && !delivery.includes(field));
  const pair = supplier && vehicle ? [supplier, vehicle] : [];
  const remainingDelivery = delivery.filter(field => !pair.includes(field));
  const ordered = [movement, quantity, ...pair, ...remainingDelivery, ...other].filter(field => field !== undefined);
  return { movement, quantity, pair, remainingDelivery, other, ordered };
}

export function MaterialFields({ date, layout, stock, render }: {
  date: ReactNode; layout: ReturnType<typeof materialFieldLayout>; stock?: EntryForm["stock"]; render: (field: Field) => ReactNode;
}) {
  const color = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const twoColumns = width / fontScale >= 355;
  const row = twoColumns ? { flexDirection: "row" as const, alignItems: "flex-start" as const, gap: 8 } : { gap: 9 };
  const column = twoColumns ? { flex: 1, minWidth: 0 } : undefined;
  const { movement, quantity, pair, remainingDelivery, other } = layout;
  return <>
    <Group style={card}>
      <View testID="material-date-movement" style={movement ? row : undefined}>
        <View style={movement ? column : undefined}>{date}</View>
        {movement && <View style={column}>{render({ ...movement, name: "Movement" })}</View>}
      </View>
    </Group>
    {quantity && <Group style={card}>
      {render(quantity)}
      {stock && <View testID="material-available-stock" style={[ui.between, {
        paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, backgroundColor: color.active.background }]}>
        <Text style={[ui.small, { color: color.active.text, flexShrink: 1 }]}>Available for this entry</Text>
        <Text style={[ui.small, font.semibold, font.tabular, { color: color.active.text, flexShrink: 1, textAlign: "right" }]}>
          {number.format(stock.available)} {stock.unit}
        </Text>
      </View>}
    </Group>}
    {!!(pair.length || remainingDelivery.length) && <Group style={card}>
      <Title small>Delivery details</Title>
      {!!pair.length && <View testID="material-supplier-vehicle" style={row}>
        {pair.map(field => <View key={field.id} style={column}>{render(field)}</View>)}
      </View>}
      {remainingDelivery.map(render)}
    </Group>}
    {!!other.length && <Group style={card}>{other.map(render)}</Group>}
  </>;
}
