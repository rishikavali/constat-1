import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { kolkataDay } from "@/lib/dashboard-date-range";
import type { Client } from "./workspace";

export function localStack() {
  const workdir = process.env.MOBILE_QA_STACK_DIR;
  if (!workdir) throw new Error("Set MOBILE_QA_STACK_DIR to your disposable local Supabase workspace.");
  const project = /^project_id *= *"([a-zA-Z0-9_-]+)"$/m.exec(readFileSync(join(workdir, "supabase/config.toml"), "utf8"))?.[1];
  if (!project) throw new Error("A local Supabase project ID is required.");
  const config = JSON.parse(execFileSync("supabase", ["status", "--workdir", workdir, "--output", "json"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  const url = new URL(config.API_URL);
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname)) {
    throw new Error("Fixtures only run against local Supabase.");
  }
  const publishableKey = (config.PUBLISHABLE_KEY ?? config.ANON_KEY) as string;
  const adminKey = (config.SERVICE_ROLE_KEY ?? config.SECRET_KEY) as string;
  if (!publishableKey || !adminKey) throw new Error("Local Supabase API keys are unavailable.");
  return { supabaseUrl: url.origin, publishableKey, adminKey, container: "supabase_db_" + project };
}

function checked<T>(result: { data: T; error: { message: string } | null }) {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

export async function saveFixtureAttendance(client: Client, siteId: string, date: string,
  entries: { employee_id: string; status: "present" | "absent"; notes: string }[]) {
  const target = { target_project_id: siteId, target_date: date };
  const snapshot = checked(await client.rpc("read_technical_attendance_day", target)) as { revision?: string } | null;
  if (!snapshot?.revision) throw new Error("The attendance QA day did not return a revision.");
  checked(await client.rpc("save_mobile_technical_attendance_day", {
    ...target, expected_revision: snapshot.revision, target_submission_id: randomUUID(), attendance_entries: entries,
  }));
}

export async function makeFixture(stack = localStack(), label = "Mobile QA") {
  const client = (key = stack.publishableKey) => createClient<Database>(stack.supabaseUrl, key,
    { auth: { persistSession: false, autoRefreshToken: false } });
  const admin = client(stack.adminKey);
  const suffix = randomUUID();
  const company = checked(await admin.from("organizations").insert({ name: "Mobile QA " + suffix }).select("id").single())!;
  const otherCompany = checked(await admin.from("organizations").insert({ name: "Other Mobile QA " + suffix }).select("id").single())!;

  async function createAccount(name: string, role: "super_admin" | "employee", coAdmin = false) {
    const id = randomUUID();
    const email = "mobile-" + id + "@example.test";
    const password = "Mobile-QA-" + randomUUID() + "!";
    checked(await admin.from("employee_invitations").insert({
      organization_id: company.id, invitee_email: email, expires_at: new Date(Date.now() + 86400000).toISOString(),
    }));
    const created = await admin.auth.admin.createUser({
      email, password, user_metadata: { full_name: name, username: "mobile_" + id.replaceAll("-", "") },
    });
    if (created.error) throw new Error(created.error.message);
    const user = created.data.user;
    const confirmed = await admin.auth.admin.updateUserById(user.id, { email_confirm: true });
    if (confirmed.error) throw new Error(confirmed.error.message);
    checked(await admin.from("organization_memberships").insert({
      organization_id: company.id, profile_id: user.id, role, status: "approved",
      can_view_summaries: coAdmin, approved_at: new Date().toISOString(),
    }));
    return { id: user.id, email, password };
  }
  const owner = await createAccount("Mobile QA Super Admin", "super_admin");
  const employee = await createAccount("Mobile QA Employee", "employee");
  const coAdmin = await createAccount("Mobile QA Co-admin", "employee", true);

  const sites = checked(await admin.from("projects").insert(
    ["North", "South", "History", "Unassigned", "Other Company"].map(suffix => ({
      organization_id: suffix === "Other Company" ? otherCompany.id : company.id,
      name: label + " " + suffix, site_name: label + " " + suffix, location: "Local QA",
      start_date: "2026-01-01", requires_payment: false, created_by: suffix === "Other Company" ? undefined : owner.id,
      legacy_material_defaults: true,
    })),
  ).select("id,name"))!;
  const byName = (name: string) => sites.find(site => site.name === label + " " + name)!.id;
  const north = byName("North"), south = byName("South"), history = byName("History");
  const siteIds = [north, south, history, byName("Unassigned"), byName("Other Company")];
  if (siteIds.some(id => !/^[a-f0-9-]{36}$/i.test(id))) throw new Error("Expected generated fixture sites.");
  function localSql(sql: string) {
    execFileSync("docker", ["exec", stack.container, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres", "-Atc", sql],
      { stdio: ["ignore", "ignore", "pipe"] });
  }
  localSql("begin; set local session_replication_role = replica; update public.projects set start_date = '2026-01-01' where id in (" +
    siteIds.map(id => "'" + id + "'").join(",") + ") and requires_payment = false; commit;");
  const ownerClient = client();
  const signIn = await ownerClient.auth.signInWithPassword({ email: owner.email, password: owner.password });
  if (signIn.error) throw new Error(signIn.error.message);
  checked(await ownerClient.from("project_memberships").insert([
    { organization_id: company.id, profile_id: employee.id, project_id: north, status: "active", tracking_metric_ids: ["attendance"],
      tracking_view_metric_ids: ["attendance"], view_work_values: false },
    { organization_id: company.id, profile_id: employee.id, project_id: south, status: "active", tracking_metric_ids: [],
      tracking_view_metric_ids: ["attendance"], view_work_values: false },
    { organization_id: company.id, profile_id: employee.id, project_id: history, status: "active", tracking_metric_ids: ["attendance"],
      tracking_view_metric_ids: ["attendance"], view_work_values: false },
    { organization_id: company.id, profile_id: coAdmin.id, project_id: north, status: "active", tracking_metric_ids: [],
      tracking_view_metric_ids: ["attendance"], view_work_values: false },
  ]));
  const roster = checked(await ownerClient.from("technical_employees").insert([
    { organization_id: company.id, project_id: north, name: "North Engineer", designation: "Engineer", employee_type: "technical" },
    { organization_id: company.id, project_id: north, name: "North Operator", designation: "Operator", employee_type: "non_technical" },
    { organization_id: company.id, project_id: south, name: "South Engineer", designation: "Engineer", employee_type: "technical" },
    { organization_id: company.id, project_id: history, name: "History Engineer", designation: "Engineer", employee_type: "technical" },
  ]).select("id,project_id,name"))!;
  const date = kolkataDay();
  for (const project of [south, history]) {
    const person = roster.find(row => row.project_id === project)!;
    await saveFixtureAttendance(ownerClient, project, date, [
      { employee_id: person.id, status: "present", notes: "Saved site history" },
    ]);
  }
  const mode = checked(await ownerClient.rpc("billing_runtime_mode"));
  checked(await admin.rpc("finish_site_completion", {
    target_project: history, actor: owner.id,
    facts: { outcome: "no_subscription", effective: null, mode },
    checked: new Date().toISOString(),
  }));
  const workItem = randomUUID();
  const fields = [
    { id: "work_sheet_quantity", name: "Quantity executed", dataType: "number", unit: "m³", required: true, showOnDashboard: false },
    { id: "work_sheet_remarks", name: "Remarks", dataType: "text", unit: "", required: false, showOnDashboard: false },
    { id: "work_sheet_removed", name: "Removed", dataType: "yes_no", unit: "", required: false, showOnDashboard: false },
  ];
  checked(await ownerClient.rpc("create_work_item_with_rate", {
    target_project_id: north, metric_id: workItem, metric_name: "Mobile QA excavation", metric_description: "",
    metric_parameters: fields, sidebar_group: "Daily Work", metric_status: "active",
    save_mode: "create", expected_updated_at: null, expected_workspace_updated_at: null,
    metric_role: "activity", rate_unit: "m³", rate_amount: 48731,
  }));
  checked(await ownerClient.from("custom_tracking_entries").insert({
    organization_id: company.id, project_id: north, definition_id: workItem, record_date: date,
    parameter_values: { work_sheet_quantity: "9" },
  }));
  return { admin, client, owner, ownerClient, employee, coAdmin, roster, north, south, history, date, companyId: company.id,
    unassigned: byName("Unassigned"), otherCompanySite: byName("Other Company"), workItem };
}
