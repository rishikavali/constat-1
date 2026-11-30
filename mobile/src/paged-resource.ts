import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { errorMessage, useResource, type MobileApi } from "./client";

export type CursorPage<Row> = { records: Row[]; next?: string };

export function usePagedResource<Row extends { id: string }, Result>(
  api: MobileApi, path: string, refresh: number, enabled: boolean, pageOf: (result: Result) => CursorPage<Row>,
) {
  const first = useResource<Result>(api, path, refresh, { enabled });
  // A new first page invalidates every cursor issued with the previous result.
  const scope = useMemo(() => ({ api, path, data: first.data, refresh }), [api, path, first.data, refresh]);
  const [append, setAppend] = useState<{ scope: typeof scope; page: CursorPage<Row> }>();
  const [pending, setPending] = useState<{ scope: typeof scope; error?: string }>();
  const flight = useRef<{ scope: typeof scope; controller: AbortController } | undefined>(undefined);
  const stopPage = useCallback(() => {
    flight.current?.controller.abort();
    flight.current = undefined;
  }, []);
  useEffect(() => () => { if (flight.current?.scope === scope) stopPage(); }, [scope, stopPage]);
  const head = useMemo(() => scope.data === undefined ? undefined : pageOf(scope.data), [pageOf, scope.data]);
  const extra = append?.scope === scope ? append.page : undefined;
  const more = extra ? extra.next : head?.next;
  const paging = pending?.scope === scope;
  const { reload: reloadFirst, refreshing } = first;
  const reload = useCallback(() => {
    stopPage();
    setPending(undefined);
    reloadFirst();
  }, [reloadFirst, stopPage]);
  const loadMore = useCallback(() => {
    if (!enabled || !more || refreshing || flight.current) return;
    const controller = new AbortController();
    const reading = { scope, controller };
    flight.current = reading;
    setPending({ scope });
    const nextPath = path + (path.includes("?") ? "&" : "?") + "before=" + encodeURIComponent(more);
    void api.request<Result>(nextPath, { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      const page = pageOf(result);
      setAppend(previous => ({ scope, page: {
        ...page, records: [...(previous?.scope === scope ? previous.page.records : []), ...page.records],
      } }));
      setPending(undefined);
    }).catch(error => {
      if (!controller.signal.aborted) setPending({ scope, error: errorMessage(error) });
    }).finally(() => {
      if (flight.current === reading) flight.current = undefined;
    });
  }, [api, enabled, more, pageOf, path, refreshing, scope]);
  const records = useMemo(() => {
    if (!head) return [];
    if (!extra) return head.records;
    const rows = new Map(head.records.map(row => [row.id, row]));
    for (const row of extra.records) if (!rows.has(row.id)) rows.set(row.id, row);
    return [...rows.values()];
  }, [head, extra]);
  return { ...first, reload, records, more, loadMore, loadingMore: paging && !pending?.error, pageError: paging ? pending?.error : undefined };
}
