import { isCalendarDay, kolkataDay } from "@/lib/dashboard-date-range";
import { z } from "zod";
import { ApiError, dataOrThrow } from "./errors";
import { requireDay, type SiteContext } from "./workspace";

export type HistoryCursor = { date: string; createdAt: string; id: string };
export type HistoryWindow = { from?: string; to: string; before?: HistoryCursor; limit: number };

const pageSize = 20;
const searchBatch = 80;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const newestFirst = (a: string, b: string) => a === b ? 0 : a > b ? -1 : 1;
const cursorText = ({ date, createdAt, id }: HistoryCursor) => [date, createdAt, id].join("~");
const timestamp = z.iso.datetime({ offset: true });

export function historyRequest(context: SiteContext, params: URLSearchParams) {
  const today = kolkataDay();
  const from = params.get("from") ?? context.site.earliestDay ?? undefined;
  const to = params.get("to") ?? today;
  if (from && (!isCalendarDay(from) || from > to) || !isCalendarDay(to) || to > today ||
      context.site.earliestDay && (!from || from < context.site.earliestDay)) {
    throw new ApiError(400, "Choose dates within this site’s available history.");
  }
  const cursor = params.get("before");
  const [date, createdAt, id, extra] = cursor?.split("~") ?? [];
  if (cursor && (!date || !isCalendarDay(date) || date > to || (from && date < from) ||
      !timestamp.safeParse(createdAt).success || !id || !uuid.test(id) || extra !== undefined)) {
    throw new ApiError(400, "This history page is unavailable. Start from the first page.");
  }
  const search = (params.get("q") ?? "").trim().slice(0, 200).toLowerCase();
  const recordDay = requireDay(context, params.get("recordDate") ?? today);
  return { from, to, before: cursor ? { date, createdAt, id: id.toLowerCase() } : undefined, search, recordDay };
}

export type HistoryRequest = ReturnType<typeof historyRequest>;

export type RowQuery<Row> = PromiseLike<{ data: Row[] | null; error: { message: string; code?: string } | null }> & {
  lte(column: "record_date", value: string): RowQuery<Row>;
  gte(column: "record_date", value: string): RowQuery<Row>;
  or(filters: string): RowQuery<Row>;
  order(column: "record_date" | "created_at" | "id", options: { ascending: boolean }): RowQuery<Row>;
  limit(count: number): RowQuery<Row>;
};

export async function historyRows<Row>(query: RowQuery<Row>, window: HistoryWindow): Promise<Row[]> {
  let rows = query.lte("record_date", window.to);
  if (window.from) rows = rows.gte("record_date", window.from);
  if (window.before) {
    const { date, createdAt, id } = window.before;
    rows = rows.or(`record_date.lt.${date},and(record_date.eq.${date},or(created_at.lt.${createdAt},and(created_at.eq.${createdAt},id.lt.${id})))`);
  }
  return dataOrThrow(await rows.order("record_date", { ascending: false }).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(window.limit)) ?? [];
}

/** Search the same labels and saved fields shown in the register. Each request
 * reads bounded, RLS-filtered batches. The cursor also advances across a sparse
 * search batch so a result on an older page is still reachable. */
export async function historyPage<Stored, Row>(
  request: HistoryRequest, load: (window: HistoryWindow) => Promise<Stored[]>,
  identity: (stored: Stored) => HistoryCursor, row: (stored: Stored) => Row,
  searchable: (row: Row) => (string | undefined)[],
) {
  const { from, to, search } = request;
  const terms = search ? search.split(/\s+/) : [];
  const limit = search ? searchBatch : pageSize + 1;
  let before = request.before;
  let exhausted = false;
  const matches: { record: Row; cursor: HistoryCursor }[] = [];
  for (let scan = 0; scan < (search ? 4 : 1); scan++) {
    const batch = (await load({ from, to, before, limit })).map(item => ({ item, ...identity(item) }))
      .sort((a, b) => newestFirst(a.date, b.date) || newestFirst(a.createdAt, b.createdAt) || newestFirst(a.id, b.id)).slice(0, limit);
    for (const { item, ...cursor } of batch) {
      const record = row(item);
      const text = terms.length ? searchable(record).filter(Boolean).join(" ").toLowerCase() : "";
      if (terms.every(term => text.includes(term))) matches.push({ record, cursor });
    }
    if (matches.length > pageSize) return {
      records: matches.slice(0, pageSize).map(item => item.record), next: cursorText(matches[pageSize - 1].cursor),
    };
    exhausted = batch.length < limit;
    if (exhausted) break;
    before = batch.at(-1);
  }
  return { records: matches.map(item => item.record), next: !exhausted && before ? cursorText(before) : undefined };
}
