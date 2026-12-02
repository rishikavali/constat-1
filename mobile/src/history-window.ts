export type CursorPage<Row> = { records: Row[]; next?: string };
type WindowPage<Row> = CursorPage<Row> & { start?: string };
export type HistoryWindow<Row> = {
  pages: WindowPage<Row>[];
  newer: (string | undefined)[];
  trimmed: boolean;
};

export function extendHistory<Row>(window: HistoryWindow<Row>, page: WindowPage<Row>, direction: "older" | "newer", limit: number): HistoryWindow<Row> {
  if (direction === "newer") {
    // A change on the server may have moved the boundary. Follow the new cursor in that case.
    const contiguous = page.next === window.pages[0]?.start;
    return {
      pages: [page, ...(contiguous ? window.pages : [])].slice(0, limit),
      newer: window.newer.slice(0, -1),
      trimmed: window.trimmed,
    };
  }
  const pages = [...window.pages, page];
  if (pages.length <= limit) return { ...window, pages };
  const first = pages.shift()!;
  const newer = [...window.newer, first.start];
  // Bookmarks are small and bounded. Jumping to newest can always restart the complete history.
  return { pages, newer: newer.slice(-64), trimmed: window.trimmed || newer.length > 64 };
}

export function historyRows<Row extends { id: string }>(pages: readonly CursorPage<Row>[]) {
  const rows = new Map<string, Row>();
  for (const page of pages) {
    for (const row of page.records) {
      if (!rows.has(row.id)) rows.set(row.id, row);
    }
  }
  return [...rows.values()];
}
