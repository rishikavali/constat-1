import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { errorMessage, useResource, type MobileApi } from "./client";
import { extendHistory, historyRows, type CursorPage, type HistoryWindow } from "./history-window";

export type { CursorPage } from "./history-window";

type Direction = "older" | "newer";
const emptyWindow = { pages: [], newer: [], trimmed: false };

export function usePagedResource<Row extends { id: string }, Result>(
  api: MobileApi, path: string, refresh: number, enabled: boolean, pageOf: (result: Result) => CursorPage<Row>,
  { active = enabled, capacity = Infinity }: { active?: boolean; capacity?: number } = {},
) {
  const first = useResource<Result>(api, path, refresh, { enabled });
  // A new first page replaces the previous window and every cursor it issued.
  const scope = useMemo(() => ({ api, path, data: first.data, refresh }), [api, path, first.data, refresh]);
  const [retained, setRetained] = useState<{ scope: typeof scope; window: HistoryWindow<Row> }>();
  const [pending, setPending] = useState<{ scope: typeof scope; direction: Direction; error?: string }>();
  const flight = useRef<{ scope: typeof scope; controller: AbortController } | undefined>(undefined);
  const stopPage = useCallback(() => {
    flight.current?.controller.abort();
    flight.current = undefined;
  }, []);
  if (retained && retained.scope !== scope) setRetained(undefined);
  if (pending && pending.scope !== scope) setPending(undefined);
  useEffect(() => () => { if (flight.current?.scope === scope) stopPage(); }, [scope, stopPage]);
  const initial = useMemo<HistoryWindow<Row>>(() => scope.data === undefined ? emptyWindow : {
    ...emptyWindow, pages: [pageOf(scope.data)],
  }, [pageOf, scope.data]);
  const window = retained?.scope === scope ? retained.window : initial;
  const more = window.pages.at(-1)?.next;
  const hasNewerPage = window.newer.length > 0;
  const hasNewer = hasNewerPage || window.trimmed;
  const paging = pending?.scope === scope ? pending : undefined;
  const { reload: reloadFirst, refreshing } = first;
  const reload = useCallback(() => {
    stopPage();
    setPending(undefined);
    reloadFirst();
  }, [reloadFirst, stopPage]);
  const load = useCallback((direction: Direction) => {
    if (!enabled || !active || refreshing || flight.current) return;
    if (direction === "older" ? !more : !hasNewerPage) return;
    const start = direction === "older" ? more : window.newer.at(-1);
    const controller = new AbortController();
    const reading = { scope, controller };
    flight.current = reading;
    setPending({ scope, direction });
    const pagePath = start ? path + (path.includes("?") ? "&" : "?") + "before=" + encodeURIComponent(start) : path;
    void api.request<Result>(pagePath, { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      const next = extendHistory(window, { ...pageOf(result), start }, direction, capacity);
      setRetained({ scope, window: next });
      setPending(undefined);
    }).catch(error => {
      if (!controller.signal.aborted) setPending({ scope, direction, error: errorMessage(error) });
    }).finally(() => {
      if (flight.current === reading) flight.current = undefined;
    });
  }, [api, active, enabled, capacity, more, hasNewerPage, pageOf, path, refreshing, scope, window]);
  const loadMore = useCallback(() => load("older"), [load]);
  const loadNewer = useCallback(() => load("newer"), [load]);
  const resetWindow = useCallback(() => {
    stopPage();
    setPending(undefined);
    setRetained(undefined);
  }, [stopPage]);
  const records = useMemo(() => historyRows(window.pages), [window.pages]);
  return { ...first, reload, records, scope, windowStart: window.pages[0]?.start, more, loadMore, loadingMore: paging?.direction === "older" && !paging.error,
    pageError: paging?.direction === "older" ? paging.error : undefined,
    hasNewer, hasNewerPage, loadNewer, resetWindow, loadingNewer: paging?.direction === "newer" && !paging.error,
    newerError: paging?.direction === "newer" ? paging.error : undefined };
}
