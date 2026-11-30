import assert from "node:assert/strict";
import { test } from "node:test";
import { extendHistory, historyRows, type HistoryWindow } from "../src/history-window";

function page(number: number) {
  return {
    start: number ? "cursor-" + number : undefined,
    next: "cursor-" + (number + 1),
    records: [{ id: String(number), revision: 1 }],
  };
}

test("retains a bounded window and replays both directions without dropping history", () => {
  let window: HistoryWindow<ReturnType<typeof page>["records"][number]> = { pages: [page(0)], newer: [], trimmed: false };
  for (let index = 1; index < 9; index++) window = extendHistory(window, page(index), "older", 6);
  assert.deepEqual(historyRows(window.pages).map(record => record.id), ["3", "4", "5", "6", "7", "8"]);
  assert.deepEqual(window.newer, [undefined, "cursor-1", "cursor-2"]);
  for (let index = 2; index >= 0; index--) window = extendHistory(window, page(index), "newer", 6);
  assert.deepEqual(historyRows(window.pages).map(record => record.id), ["0", "1", "2", "3", "4", "5"]);
  assert.equal(window.pages.at(-1)?.next, "cursor-6");
  assert.equal(window.newer.length, 0);
});

test("keeps the first copy of each row and discards incompatible cursor neighbours", () => {
  const first = page(3);
  const repeated = { ...page(4), records: [{ id: "3", revision: 0 }, ...page(4).records] };
  let window = { pages: [first, repeated], newer: ["cursor-2"], trimmed: false } as HistoryWindow<(typeof first.records)[number]>;
  assert.deepEqual(historyRows(window.pages), [{ id: "3", revision: 1 }, { id: "4", revision: 1 }]);
  const changed = { ...page(2), next: "reissued-cursor" };
  window = extendHistory(window, changed, "newer", 6);
  assert.deepEqual(window.pages, [changed]);
});

test("caps the bookmark index for very long histories while retaining the newest replay option", () => {
  let window: HistoryWindow<ReturnType<typeof page>["records"][number]> = { pages: [page(0)], newer: [], trimmed: false };
  for (let index = 1; index < 80; index++) window = extendHistory(window, page(index), "older", 6);
  assert.equal(window.pages.length, 6);
  assert.equal(window.newer.length, 64);
  assert.ok(window.trimmed);
  assert.equal(window.newer.at(-1), "cursor-73");
});
