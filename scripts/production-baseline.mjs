// Offline renderer for the first production database only. Never link the
// checkout or edit a migration already applied to staging.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const source = new URL("../supabase/migrations/", import.meta.url);
const reviewed = "4102b7f557b9c1661588e733883a371b5350a90b641abfb503fb22986fc653bd";
const last = "20261221000000";

export function productionBaseline() {
  const files = readdirSync(source).filter(f => f.endsWith(".sql") && f.slice(0, 14) <= last).sort();
  const hash = createHash("sha256");
  const statements = files.map(file => {
    const sql = readFileSync(new URL(file, source), "utf8");
    hash.update(file + "\0").update(sql).update("\0");
    return [file, sql];
  });
  if (files.length !== 104 || hash.digest("hex") !== reviewed) throw Error("Review baseline history first.");

  return statements.map(([file, original]) => {
    const version = file.slice(0, 14);
    let sql = original;
    if (version === "20260919000100") {
      // Even with automatic Data API access off, new tables can inherit TRUNCATE.
      sql = `alter default privileges for role postgres in schema public
  revoke all privileges on tables from anon, authenticated, service_role;
` + sql;
    }
    // These seven tables precede the shared mode guard. Keep the structure
    // used by later functions, but never accept a Test Mode row.
    sql = sql.replace(/^create table public\.razorpay_test_\w+ \($/gm,
      "$&\n  constraint production_no_test_data check (false),");
    if (version === "20260930000300") {
      // Select the ledger namespace on creation. This never enables checkout.
      sql = sql.replace("default 'test' check(mode in ('test','live'))",
        "default 'live' check(mode = 'live')");
    }
    if (version === "20261016130109") {
      // Retain site completion and cancellation, omit the entire scheduler
      // installer and its Vault token. The staging-only RPC always denies.
      sql = sql.slice(0, sql.indexOf("-- Staging scheduler.")) + `
create function public.authorize_site_lifecycle_worker(token text) returns boolean
language sql stable set search_path='' as $$ select false $$;
revoke all on function public.authorize_site_lifecycle_worker(text) from public,anon,authenticated;
grant execute on function public.authorize_site_lifecycle_worker(text) to service_role;
`;
    }
    if (version === last) {
      sql = readFileSync(new URL("../supabase/production/verify.sql", import.meta.url), "utf8");
      file = last + "_production_isolation.sql";
    } else if (sql !== original) {
      file = file.replace(".sql", "_production.sql");
    }
    if (/\b(?:pg_cron|pg_net|cron\.schedule|net\.http_|vault\.create_secret)|https?:\/\//i.test(sql)) {
      throw Error("Unexpected external integration in " + file);
    }
    return [file, sql];
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw Error("Supply a new, empty work directory outside the checkout.");
  const dest = resolve(process.argv[2]);
  if (dest.startsWith(fileURLToPath(new URL("../", import.meta.url))) || dest === sep) {
    throw Error("Keep production migration output outside the checkout.");
  }
  const files = productionBaseline();
  mkdirSync(dest, { mode: 0o700 });
  const target = join(dest, "supabase", "migrations");
  mkdirSync(target, { recursive: true });
  for (const [file, sql] of files) writeFileSync(join(target, file), sql, { flag: "wx" });
  console.log("Rendered", files.length, "production migrations");
}
