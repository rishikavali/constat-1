import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const mobile = fileURLToPath(new URL("../", import.meta.url));
const staging = JSON.parse(readFileSync(join(mobile, "staging.json"), "utf8"));
const message = process.argv.slice(2).join(" ").trim();
if (!message) throw new Error('Use npm run update:staging -- "Describe this update".');

const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("EXPO_PUBLIC_")));
Object.assign(env, {
  CONSTAT_APP_VARIANT: "staging",
  EXPO_NO_DOTENV: "1",
  EXPO_PUBLIC_CONSTAT_WEBSITE_ORIGIN: process.env.EXPO_PUBLIC_CONSTAT_WEBSITE_ORIGIN ?? "",
  EXPO_PUBLIC_CONSTAT_API_URL: staging.apiUrl,
});

function run(bin, args) {
  const result = spawnSync(bin, args, { cwd: mobile, env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(bin + " failed.");
}

const output = mkdtempSync(join(tmpdir(), "constat-staging-update-"));
try {
  run(join(mobile, "node_modules/.bin/expo"), ["export", "--platform", "ios", "--platform", "android",
    "--max-workers", "2", "--dump-assetmap", "--output-dir", output]);

  const metadata = JSON.parse(readFileSync(join(output, "metadata.json"), "utf8"));
  for (const platform of ["ios", "android"]) {
    const bundle = readFileSync(join(output, metadata.fileMetadata[platform].bundle));
    if (!bundle.includes(staging.apiUrl)) throw new Error(platform + " is missing the staging API URL.");
    if (/SUPABASE_SERVICE_ROLE_KEY|SUPABASE_DB_URL|MOBILE_SESSION_KEY|\.env\.api\.local|constat-mobile-staging-[a-z0-9-]+@example\.test/.test(bundle.toString("latin1"))) {
      throw new Error(platform + " contains server or QA configuration.");
    }
  }

  run("npx", ["--yes", "eas-cli@27.11.0", "update", "--channel", staging.updateChannel, "--environment", "preview",
    "--platform", "all", "--message", message, "--input-dir", output, "--skip-bundler", "--non-interactive", "--json"]);
} finally {
  rmSync(output, { recursive: true, force: true });
}
