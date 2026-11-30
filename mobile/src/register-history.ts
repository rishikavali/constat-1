import { useCallback, useEffect, useRef, useState } from "react";
import type { HistoryRange } from "../shared/contracts";
import { errorMessage, useResource, type MobileApi } from "./client";

type Page<Row> = { records: Row[]; next?: string };

export function useRegisterHistory<Row extends { id: string }, Result extends Page<Row>>(
  api: MobileApi, base: string, range: HistoryRange | undefined, recordDay: string, search: string,
  refresh = 0, enabled = true,
) {
  const [query, setQuery] = useState(search.trim());
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 240);
    return () => clearTimeout(timer);
  }, [search]);
  const path = base + "&recordDate=" + encodeURIComponent(recordDay) +
    (range ? "&from=" + encodeURIComponent(range.from) + "&to=" + encodeURIComponent(range.to) : "") +
    (query ? "&q=" + encodeURIComponent(query) : "");
  const first = useResource<Result>(api, path, refresh, { enabled });
  const scope = path + ":" + refresh;
  const [append, setAppend] = useState<{ scope: string; page: Page<Row> }>();
  const [pending, setPending] = useState<{ scope: string; error?: string }>();
  const inFlight = useRef<AbortController | null>(null);
  useEffect(() => () => { inFlight.current?.abort(); inFlight.current = null; }, [scope, api]);
  const extra = append?.scope === scope ? append.page : undefined;
  const more = extra ? extra.next : first.data?.next;
  const paging = pending?.scope === scope;
  const loadMore = useCallback(() => {
    if (!more || inFlight.current) return;
    const controller = new AbortController();
    inFlight.current = controller;
    setPending({ scope });
    void api.request<Page<Row>>(path + "&before=" + encodeURIComponent(more), { signal: controller.signal }).then(page => {
      if (controller.signal.aborted) return;
      setAppend(previous => ({
        scope, page: { ...page, records: [...(previous?.scope === scope ? previous.page.records : []), ...page.records] },
      }));
      setPending(undefined);
    }).catch(error => {
      if (!controller.signal.aborted) setPending({ scope, error: errorMessage(error) });
    }).finally(() => {
      if (inFlight.current === controller) inFlight.current = null;
    });
  }, [api, more, path, scope]);
  const records = first.data ? [...new Map([...first.data.records, ...(extra?.records ?? [])].map(row => [row.id, row])).values()] : [];
  useEffect(() => {
    if (enabled && query && first.data && !records.length && more && !paging) {
      const frame = requestAnimationFrame(loadMore);
      return () => cancelAnimationFrame(frame);
    }
  }, [enabled, first.data, loadMore, more, paging, query, records.length]);
  return {
    ...first, records, more, loadMore, loadingMore: paging && !pending?.error,
    pageError: paging ? pending?.error : undefined,
    seeking: !!query && !!more && !records.length && !pending?.error,
  };
}
