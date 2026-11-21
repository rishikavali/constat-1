import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Table } from "@/components/ui";
import { recordListEmptyKind, viewableRecordCount } from "@/lib/record-list-state";

const noop = () => {};
const changePeriod = () => {};
const columns = [{ title: "Record", render: (row: { id: string }) => row.id }];

function renderList(totalCount: number, periodCount: number, rows: { id: string }[] = [], canAdd = true) {
  return renderToStaticMarkup(createElement(Table, {
    rows,
    columns,
    recordList: { totalCount, periodCount, onClear: noop, onChangePeriod: changePeriod },
    action: canAdd ? createElement("button", null, "Add entry") : undefined,
  }));
}

describe("shared record-list states", () => {
  it("distinguishes search/filter matches from a period with no records", () => {
    expect(recordListEmptyKind(0, { totalCount: 4, periodCount: 2, onClear: noop, onChangePeriod: changePeriod })).toBe("matching");
    expect(renderList(4, 2)).toContain("No matching records");
    expect(renderList(4, 2)).toContain("Clear search and filters");
    expect(renderList(4, 0)).toContain("No records in this period");
    expect(renderList(4, 0)).toContain("Change period");
    expect(renderList(4, 0)).not.toContain("Clear search and filters");
  });

  it("offers Add only when the caller permits creation", () => {
    expect(renderList(0, 0)).toContain("No entries yet.");
    expect(renderList(0, 0)).toContain("Add entry");
    expect(renderList(0, 0, [], false)).not.toContain("Add entry");
  });

  it("does not offer another period for records before the site's reporting start", () => {
    const records = [{ date: "2026-10-01" }, { date: "2026-11-05" }];
    expect(viewableRecordCount(records, "2026-11-01")).toBe(1);
    expect(viewableRecordCount(records.slice(0, 1), "2026-11-01")).toBe(0);
    expect(recordListEmptyKind(0, { totalCount: 0, periodCount: 0, onClear: noop, onChangePeriod: changePeriod })).toBe("entries");
  });

  it("keeps the count but hides inactive arrows for a single-page list", () => {
    const onePage = renderList(1, 1, [{ id: "saved" }]);
    expect(onePage).toContain('<div class="pagination"><span>1 record</span></div>');
    expect(onePage).not.toContain("Previous page");
    expect(onePage).not.toContain("Next page");
    const twoPages = renderToStaticMarkup(createElement(Table, {
      rows: [{ id: "a" }, { id: "b" }], columns, pageSize: 1,
      recordList: { totalCount: 2, periodCount: 2, onClear: noop },
    }));
    expect(twoPages).toContain("1–1 of 2 records");
    expect(twoPages).toContain("Previous page");
    expect(twoPages).toContain("Next page");
  });
});
