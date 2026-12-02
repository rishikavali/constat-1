import { useEffect, useState } from "react";
import type { HistoryRange } from "../shared/contracts";
import type { MobileApi } from "./client";
import { usePagedResource, type CursorPage } from "./paged-resource";

const historyPage = <Row,>(page: CursorPage<Row>) => page;

export function useRegisterHistory<Row extends { id: string }, Result extends CursorPage<Row>>(
  api: MobileApi, base: string, range: HistoryRange | undefined, recordDay: string, search: string,
  refresh = 0, enabled = true, visible = enabled,
) {
  const [opened, setOpened] = useState(visible);
  if (visible && !opened) setOpened(true);
  const [query, setQuery] = useState(search.trim());
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 240);
    return () => clearTimeout(timer);
  }, [search]);
  const path = base + "&recordDate=" + encodeURIComponent(recordDay) +
    (range ? "&from=" + encodeURIComponent(range.from) + "&to=" + encodeURIComponent(range.to) : "") +
    (query ? "&q=" + encodeURIComponent(query) : "");
  const result = usePagedResource<Row, Result>(api, path, refresh, enabled && (opened || visible), historyPage, { active: visible, capacity: 6 });
  const { data, records, loadMore, more, loadingMore, pageError, refreshing } = result;
  const seeking = !!query && !!more && !records.length && !pageError;
  useEffect(() => {
    if (visible && seeking && !refreshing && data && !loadingMore) {
      const frame = requestAnimationFrame(loadMore);
      return () => cancelAnimationFrame(frame);
    }
  }, [visible, seeking, refreshing, data, loadingMore, loadMore]);
  return { ...result, seeking, path };
}
