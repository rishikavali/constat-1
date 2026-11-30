import { useLayoutEffect, useRef } from "react";
import type { FlatList, NativeScrollEvent, NativeSyntheticEvent } from "react-native";

export function useHistoryScroll<Row extends { id: string }>(records: readonly Row[], scope: object, start: string | undefined, sizing: string) {
  const list = useRef<FlatList<Row>>(null);
  const offset = useRef(0);
  const adjusting = useRef(false);
  const resetting = useRef(false);
  const heights = useRef(new Map<string, number>());
  const previous = useRef({ records, scope, start, sizing });

  useLayoutEffect(() => {
    const old = previous.current;
    previous.current = { records, scope, start, sizing };
    if (old.sizing !== sizing || old.scope !== scope) {
      heights.current.clear();
      return;
    }
    if (resetting.current) {
      resetting.current = false;
      list.current?.scrollToOffset({ offset: 0, animated: false });
      return;
    }
    if (old.start === start) return;
    // Moving the window changes indices even though the same records are still on screen.
    // Keep their position using the measured height of the rows added or removed above them.
    const removed = old.records.findIndex(row => row.id === records[0]?.id);
    const added = records.findIndex(row => row.id === old.records[0]?.id);
    const measured = [...heights.current.values()];
    const estimate = measured.length ? measured.reduce((total, height) => total + height, 0) / measured.length : 65;
    const total = (rows: readonly Row[], count: number) => rows.slice(0, count)
      .reduce((height, row) => height + (heights.current.get(row.id) ?? estimate), 0);
    const next = removed >= 0 ? offset.current - total(old.records, removed) :
      added >= 0 ? offset.current + total(records, added) : 0;
    adjusting.current = true;
    let settle: number | undefined;
    const frame = requestAnimationFrame(() => {
      offset.current = Math.max(0, next);
      list.current?.scrollToOffset({ offset: offset.current, animated: false });
      settle = requestAnimationFrame(() => { adjusting.current = false; });
    });
    return () => {
      cancelAnimationFrame(frame);
      if (settle !== undefined) cancelAnimationFrame(settle);
      adjusting.current = false;
    };
  }, [records, scope, start, sizing]);

  function measure(id: string, height: number) {
    heights.current.delete(id);
    heights.current.set(id, height);
    if (heights.current.size > 240) {
      const oldest = heights.current.keys().next().value;
      if (oldest !== undefined) heights.current.delete(oldest);
    }
  }

  return {
    list, adjusting, measure,
    onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => { offset.current = nativeEvent.contentOffset.y; },
    reset: () => { resetting.current = true; },
  };
}
