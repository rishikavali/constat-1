export type RecordListState = {
  totalCount: number;
  periodCount: number;
  emptyMessage?: { title: string; description: string };
  onClear: () => void;
  onChangePeriod?: () => void;
  history?: { scope: string; filters: string };
};

export type RecordListEmptyKind = "matching" | "period" | "entries";

export function viewableRecordCount<T>(
  rows: T[],
  minimumDate: string | null,
): number {
  return rows.filter((row) => {
    const date = row && typeof row === "object" && "date" in row ? row.date : undefined;
    return !minimumDate || typeof date !== "string" || date >= minimumDate;
  }).length;
}

export function recordListEmptyKind(
  visibleCount: number,
  { totalCount, periodCount, onChangePeriod }: RecordListState,
): RecordListEmptyKind | null {
  if (visibleCount > 0) return null;
  if (totalCount === 0) return "entries";
  if (periodCount === 0 && onChangePeriod) return "period";
  return "matching";
}
