import { existsSync, writeFileSync } from "node:fs";
import { localStack, makeFixture } from "./local-fixture";
import { makeMachineryFixture } from "./machinery-fixture";
import { makeRecordingFixture } from "./recording-fixture";

async function main() {
  const stack = localStack();
  const machinery = process.argv.includes("--machinery");
  const recording = process.argv.includes("--recording");
  const file = recording ? ".env.qa-recording.json" : machinery ? ".env.qa-machinery.json" : ".env.qa-accounts.json";
  if (existsSync(file)) throw new Error("Use the existing disposable accounts or move the prior QA account file before seeding again.");
  const { owner, employee, coAdmin, north, south, history } = await (recording ? makeRecordingFixture(stack) :
    machinery ? makeMachineryFixture(stack) : makeFixture(stack));
  writeFileSync(file, JSON.stringify(recording ? { employee, sites: { north, south } } :
    { owner, employee, coAdmin, sites: { north, south, history } }, null, 2), { mode: 0o600, flag: "wx" });
  try {
    writeFileSync(".env.api.local", [
      "MOBILE_SUPABASE_URL=" + stack.supabaseUrl,
      "MOBILE_SUPABASE_PUBLISHABLE_KEY=" + stack.publishableKey,
      "",
    ].join("\n"), { mode: 0o600, flag: "wx" });
    console.info("Wrote the local API configuration to .env.api.local.");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    console.info("Use the existing .env.api.local for this local stack.");
  }
  console.info("Created disposable accounts. Open " + file + " locally for the sign-in details.");
}
void main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
