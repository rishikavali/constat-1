// Rollback-only tests in the EXISTING disposable local container, never linked
// CLI SQL and never .env.local. No installation, reset, or migration commit.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
const container = "supabase_db_constat-1";
const psql = (input) => execFileSync("docker", ["exec", "-i", container, "psql", "-X", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-At"], { input, encoding: "utf8", maxBuffer: 8 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] });
const target = psql("select current_database() || ':' || (inet_server_addr() is null)::text;\n").trim();
if (target !== "postgres:true") throw new Error("Disposable local Unix-socket target not verified.");
const before = psql("select version from supabase_migrations.schema_migrations order by version;\n");
const applied = new Set(before.trim().split("\n"));
const pending = readdirSync("supabase/migrations").filter(name => name.endsWith(".sql") && !applied.has(name.split("_")[0])).sort();
if (pending.some(name => !["20260928000100_razorpay_test_backend.sql", "20260929000100_razorpay_test_entitlements.sql", "20260930000100_site_billing_recovery.sql", "20260930000200_subscription_replacement.sql", "20260930000300_live_billing_boundary.sql"].includes(name))) throw new Error("Unexpected local pending migration; review required.");
const files = process.argv.slice(2);
// Historical suites explicitly test retired grants on the current schema.
const suites = files.length === 1 && files[0] === "--all"
  ? readdirSync("supabase/tests").filter(name => name.endsWith(".sql")).sort().map(name => `supabase/tests/${name}`)
  : files.length ? files : ["supabase/tests/razorpay_test_entitlements.test.sql"];
let total = 0;
for (const file of suites) {
  if (!/^supabase\/tests\/[\w.]+\.sql$/.test(file)) throw new Error("Only repository SQL suites allowed.");
  const test = readFileSync(file, "utf8");
  if (!/^begin;/i.test(test) || !/rollback;\s*$/i.test(test)) throw new Error("Test must be rollback-only.");
  const input = test.replace(/^begin;/i, () => `begin;\n${pending.map(name => readFileSync(`supabase/migrations/${name}`, "utf8")).join("\n")}\n`);
  let output;
  try { output = psql(input); } catch (error) {
    // Local synthetic fixtures only; never print a connection string or env.
    console.error(`${file}: SQL execution failed\n${String(error.stderr ?? "").slice(-3000)}`); process.exit(1);
  }
  const assertions = output.split("\n").filter(line => /^(not )?ok \d+/.test(line));
  const failures = output.split("\n").filter(line => /^not ok|^#|^1\.\./.test(line));
  const plans = [...output.matchAll(/^1\.\.(\d+)\s*$/gm)];
  if (assertions.some(line => line.startsWith("not ok")) || !assertions.length ||
      plans.length !== 1 || Number(plans[0][1]) !== assertions.length || /^Bail out!/m.test(output)) {
    console.error(`${file}: FAILED\n${failures.join("\n")}`); process.exit(1);
  }
  total += assertions.length; console.log(`${file}: PASS ${assertions.length} assertions (rolled back)`);
}
if (psql("select version from supabase_migrations.schema_migrations order by version;\n") !== before) throw new Error("Local migration inventory changed unexpectedly.");
console.log(`PASS: ${total} assertions / ${suites.length} suites. Local migration inventory unchanged; no migration applied.`);
