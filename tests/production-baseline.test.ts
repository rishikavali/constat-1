import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { productionBaseline } from "../scripts/production-baseline.mjs";

const files = productionBaseline();
const history = readdirSync("supabase/migrations")
  .filter(f => f.endsWith(".sql") && f.slice(0, 14) <= "20261221000000").sort();
const version = (file: string) => file.slice(0, 14);

it("keeps staging versions in order and labels each production difference", () => {
  expect(files).toHaveLength(104);
  expect(files.map(([name]) => version(name))).toEqual(history.map(version));
  const edited = files.filter(([, sql], i) =>
    sql !== readFileSync("supabase/migrations/" + history[i], "utf8"));
  expect(edited.map(([name]) => version(name))).toEqual([
    "20260919000100", "20260928000100", "20260929000100", "20260930000100",
    "20260930000300", "20261016130109", "20261221000000",
  ]);
  for (const [name] of edited) expect(name).toContain("_production");
});

it("blocks Test writes before the billing mode exists and omits staging integration", () => {
  const sql = files.map(([, statement]) => statement).join("\n");
  expect(sql.match(/create table public\.razorpay_test_\w+ \(\s+constraint production_no_test_data check \(false\)/g))
    .toHaveLength(7);
  expect(sql).toContain("default 'live' check(mode = 'live')");
  expect(sql).not.toMatch(/cron\.schedule|vault\.create_secret|net\.http_|pg_cron|pg_net|https?:\/\//i);
  expect(sql).toContain("create function public.due_site_subscription_holds()");
  expect(sql).toContain("as $$ select false $$");
  expect(sql).toContain("on public.employee_invitations to service_role");
});
