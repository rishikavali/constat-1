export type RecordListState = {
  totalCount: number;
  periodCount: number;
  onClear: () => void;
  onChangePeriod?: () => void;
};

export type RecordListEmptyKind = "matching" | "period" | "entries";

export function recordListEmptyKind(
  visibleCount: number,
  { totalCount, periodCount, onChangePeriod }: RecordListState,
): RecordListEmptyKind | null {
  if (visibleCount > 0) return null;
  if (totalCount === 0) return "entries";
  if (periodCount === 0 && onChangePeriod) return "period";
  return "matching";
}
