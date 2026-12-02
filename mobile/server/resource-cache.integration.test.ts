import assert from "node:assert/strict";
import { test } from "node:test";
import { ResourceCache } from "../src/resource-cache";
import { canShowWorkValues, removeHiddenWorkValues } from "../src/work-value-access";

const north = "/v1/sites/north/records?date=2026-11-26&metric=issues&id=1";
const south = north.replace("/north/", "/south/");

function pendingReads() {
  const requests: { path: string; resolve: (data: unknown) => void; reject: (error: Error) => void }[] = [];
  const cache = new ResourceCache(path => new Promise((resolve, reject) => requests.push({ path, resolve, reject })));
  return { cache, requests };
}

test("concurrent and recent reads share one request without mixing site, day, metric or record", async () => {
  const { cache, requests } = pendingReads();
  const initial = cache.read<string>(north);
  assert.equal(cache.read(north), initial);
  assert.equal(cache.read(north, true), initial);
  const otherPaths = [south, north.replace("11-26", "11-25"), north.replace("issues", "accounts"), north.replace("id=1", "id=2")];
  const otherReads = otherPaths.map(path => cache.read(path));
  assert.deepEqual(requests.map(request => request.path), [north, ...otherPaths]);
  for (const request of requests) request.resolve(request.path);
  assert.equal(await initial, north);
  assert.deepEqual(await Promise.all(otherReads), otherPaths);
  assert.equal(await cache.read(north), north);
  assert.equal(requests.length, 5);
});

test("a refresh keeps visible data and an invalidated response cannot fill the cache", async () => {
  const { cache, requests } = pendingReads();
  cache.prime(north, { count: 0 });
  const unsubscribe = cache.subscribe(north, () => {});
  const beforeSave = cache.read(north, true);
  assert.deepEqual(cache.snapshot(north).data, { count: 0 });
  cache.invalidate(path => path === north, () => true);
  const afterSave = cache.read(north);
  assert.deepEqual(cache.snapshot(north).data, { count: 0 });
  requests[0].resolve({ count: -1 });
  await assert.rejects(beforeSave, /out of date/);
  requests[1].resolve({ count: 1 });
  await afterSave;
  assert.deepEqual(cache.snapshot(north).data, { count: 1 });
  const offline = cache.read(north, true);
  requests[2].reject(new Error("offline"));
  await assert.rejects(offline, /offline/);
  assert.deepEqual(cache.snapshot(north), { data: { count: 1 }, error: "offline" });
  unsubscribe();
});

test("access denial and session clear cannot revive an in-flight result", async () => {
  const { cache, requests } = pendingReads();
  cache.prime(north, "prior record");
  cache.prime(south, "other site");
  const unsubscribe = cache.subscribe(north, () => {});
  const pending = cache.read(north, true);
  cache.invalidate(path => path.startsWith("/v1/sites/north/"), () => false, "Access denied");
  assert.deepEqual(cache.snapshot(north), { error: "Access denied" });
  assert.equal(cache.snapshot(south).data, "other site");
  requests[0].resolve("late private value");
  await assert.rejects(pending, /out of date/);
  const after = cache.read(south, true);
  cache.clear();
  requests[1].resolve("signed out value");
  await assert.rejects(after, /out of date/);
  assert.deepEqual(cache.snapshot(north), {});
  assert.deepEqual(cache.snapshot(south), {});
  unsubscribe();
});

test("processing an Employee role purges the work value cache without losing quantities or expenses", async () => {
  const work = "/v1/sites/north/records/entry?metric=custom%3Awork-item";
  const expense = "/v1/sites/north/records/entry?metric=accounts";
  const quantity = { values: { work_sheet_quantity: "2" } };
  const valued = { ...quantity, individualValue: { rate: 25, value: 50, unit: "m³" } };
  const bill = { values: { amount: "200" } };
  const access = new Set(["north"]);
  let respond!: (data: unknown) => void;
  const cache = new ResourceCache(async path => {
    const data = await new Promise(resolve => { respond = resolve; });
    return removeHiddenWorkValues(path, data, access);
  });
  cache.prime(work, valued);
  cache.prime(expense, bill);
  const pending = cache.read(work, true);
  assert.equal(canShowWorkValues({ id: "north", name: "QA", earliestDay: null, readOnly: false,
    role: "Employee", canViewWorkValues: true }), false);
  access.clear();
  cache.updateData((path, data) => removeHiddenWorkValues(path, data, access));
  assert.deepEqual(cache.snapshot(work).data, quantity);
  assert.deepEqual(cache.snapshot(expense).data, bill);
  respond(valued);
  assert.deepEqual(await pending, quantity);
  assert.deepEqual(cache.snapshot(work).data, quantity);
});
