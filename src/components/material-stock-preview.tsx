import { number } from "@/lib/format";

export function materialStockAfterDraft(
  available: number,
  draft: unknown,
  savedContribution = 0,
  maximum = 1e9,
): number | undefined {
  const text = typeof draft === "string" ? draft.trim() : "";
  if (typeof draft === "string" && !/^[-+]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][-+]?[0-9]+)?$/.test(text))
    return undefined;
  if (typeof draft !== "string" && typeof draft !== "number") return undefined;
  const quantity = Number(draft);
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > maximum) return undefined;
  return Math.round((available - savedContribution - quantity) * 1e6) / 1e6;
}

export function MaterialStockPreview({
  available,
  draft,
  savedContribution = 0,
  unit,
  maximum,
}: {
  available: number;
  draft: unknown;
  savedContribution?: number;
  unit: string;
  maximum?: number;
}) {
  const after = materialStockAfterDraft(available, draft, savedContribution, maximum);
  const amount = (value: number) => `${number(value, 6)}${unit ? ` ${unit}` : ""}`;
  return (
    <small className="material-stock-preview">
      Available: {amount(available)}
      {after !== undefined && <> → After this entry: {amount(after)}</>}
    </small>
  );
}
