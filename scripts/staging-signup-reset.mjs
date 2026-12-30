// Project administrators only. There is deliberately no HTTP reset endpoint,
// provider write, Auth admin deletion or workspace mutation in this tool.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { build } from "esbuild";
import { z } from "zod";

const ref = "ckyhjqyswmswewmkwcnb";
const sqlText = value => "convert_from(decode('" + Buffer.from(value).toString("hex") + "','hex'),'UTF8')";
const sqlJson = value => sqlText(JSON.stringify(value)) + "::jsonb";

function query(sql) {
  if (readFileSync("supabase/.temp/project-ref", "utf8").trim() !== ref)
    throw new Error("Link this checkout to the staging project first.");
  const child = spawnSync("supabase", ["db", "query", "--linked", "--project-ref", ref, "-o", "json", sql],
    { encoding: "utf8", timeout: 30000 });
  if (child.status !== 0)
    throw new Error("Staging database rejected the request or did not respond. Preview again before retrying.");
  const result = JSON.parse(child.stdout).rows;
  if (result?.length !== 1 || !result[0].result) throw new Error("Unexpected staging result.");
  return result[0].result;
}

// Reuse the app's Test Mode GET adapter, original provider notes and full
// invoice/charge checks. Bundle in memory so credentials never enter a build.
async function terminalEvidence(binding, preview) {
  const bundle = await build({
    platform: "node", format: "esm", bundle: true, write: false,
    alias: { "server-only": "node:module" },
    stdin: { resolveDir: process.cwd(), contents: `
      export { registrationLink } from "./src/lib/registration";
      export { replacementFacts } from "./src/lib/razorpay/replacement";
      export { fetchTestSubscription as subscription, fetchTestPlan as plan,
        fetchTestInvoice as invoice, fetchTestInvoices as invoices,
        fetchTestPayment as payment } from "./src/lib/razorpay/client";` },
  });
  const provider = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
  if (binding.provider_mode !== "test" || !binding.subscription_id) throw new Error("No bound Test Mode subscription.");
  let matched = false;
  const evidence = await provider.replacementFacts(provider.registrationLink(binding), {
    ...provider,
    async invoice(id) {
      const invoice = await provider.invoice(id);
      if (invoice.id === preview.invoice && invoice.payment_id === preview.payment && invoice.status === "paid")
        matched = true;
      return invoice;
    },
  });
  if (Boolean(preview.invoice) !== matched || Boolean(preview.payment) !== matched)
    throw new Error("Original payment and invoice were not confirmed.");
  return evidence;
}

async function main() {
  const [action, address, ...extra] = process.argv.slice(2);
  const email = z.email().max(254).safeParse(address?.trim().toLowerCase());
  if (!["preview", "release"].includes(action) || !email.success || extra.length)
    throw new Error("Usage: npm run staging:signup -- preview|release EMAIL");
  const selected = sqlText(email.data);
  const snapshot = query("select private.staging_signup_preview(" + selected + ") as result");
  const { binding, ...summary } = snapshot;
  if (snapshot.email !== email.data) throw new Error("Selection mismatch.");
  console.log(JSON.stringify(summary, null, 2));
  if (action === "preview") return;

  if (!summary.checkout || !summary.subscription || summary.review_at || summary.auth || summary.memberships ||
      summary.members || (summary.site_id && summary.site_status !== "completed") ||
      (summary.paid_until && Date.parse(summary.paid_until) > Date.now()))
    throw new Error("Release blocked. Review the account, site and paid period with the owner.");
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Interactive approval required.");
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const approval = (await input.question("Enter the approval ticket or change reference (no secrets) > ")).trim();
    if (!/^[A-Za-z0-9._/-]{5,100}$/.test(approval)) throw new Error("Approval reference required.");
    const phrase = "RELEASE " + summary.checkout + " " + summary.subscription;
    console.log("Only the email reservation will be released. All history is retained.");
    if (await input.question("Type " + phrase + " to approve > ") !== phrase)
      throw new Error("Release not approved.");
    const proof = await terminalEvidence(binding, summary);
    const result = query(`select private.release_staging_signup(${selected},${sqlText(summary.checkout)}::uuid,
      ${sqlJson(snapshot)},${sqlJson(proof)},${sqlText(approval)}) as result`);
    if (result !== summary.checkout) throw new Error("Check staging before retrying.");
    console.log("Reservation released. Preview again to confirm.");
  } finally {
    input.close();
  }
}

main().catch(error => {
  // Never dump SQL, credential values, provider bodies or generated source.
  console.error(error instanceof Error && /^[A-Za-z0-9 .:|()/,-]{1,140}$/.test(error.message)
    ? error.message : "Reset stopped. Check the staging preview and provider access.");
  process.exitCode = 1;
});
