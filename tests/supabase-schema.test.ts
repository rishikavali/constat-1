import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL(
    "../supabase/migrations/20260919000100_initial_constat_schema.sql",
    import.meta.url,
  ),
  "utf8",
);
const databaseTypes = readFileSync(
  new URL("../src/lib/supabase/database.types.ts", import.meta.url),
  "utf8",
);
const schemaDocument = readFileSync(
  new URL("../docs/supabase-schema.md", import.meta.url),
  "utf8",
);

describe("Supabase Phase 1 schema security assertions", () => {
  it("enables RLS for every exposed application table", () => {
    const tables = [...migration.matchAll(/create table public\.(\w+)/g)].map(
      (match) => match[1],
    );
    const rlsSection = migration.slice(
      migration.indexOf("alter table public.profiles enable row level security"),
      migration.indexOf("create policy profiles_select"),
    );
    expect(tables).toHaveLength(23);
    for (const table of tables)
      expect(
        rlsSection.includes(
          `alter table public.${table} enable row level security`,
        ) || rlsSection.includes(`'${table}'`),
        `RLS declaration missing for ${table}`,
      ).toBe(true);
  });

  it("retains custom-tracking history and permits correction without client deletion", () => {
    expect(migration).toContain(
      "has_recorded_history boolean not null default false",
    );
    expect(migration).toContain(
      "create function private.mark_custom_tracking_history()",
    );
    expect(migration).toContain(
      "if old.has_recorded_history and not new.has_recorded_history",
    );
    expect(migration).toContain("create policy custom_tracking_entries_update");
    expect(migration).not.toContain(
      "create policy custom_tracking_entries_delete",
    );
    expect(migration).toContain(
      "revoke delete on public.custom_tracking_entries from authenticated",
    );
  });

  it("limits access requests to pending self-requests and separate admin resolution", () => {
    expect(migration).toMatch(
      /create policy project_access_requests_insert_self[\s\S]*requested_by = auth\.uid\(\)[\s\S]*status = 'pending'[\s\S]*resolved_at is null[\s\S]*resolved_by is null[\s\S]*private\.can_request_project/,
    );
    expect(migration).toContain(
      "create function private.validate_access_request_transition()",
    );
    expect(migration).toContain("new.resolved_by := actor");
    expect(migration).toContain("new.resolved_at := now()");
    expect(migration).not.toContain("insert into public.project_memberships");
  });

  it("blocks inactive-organization operations and serializes last-admin changes", () => {
    expect(
      migration.match(/organization\.status = 'active'/g)?.length,
    ).toBeGreaterThanOrEqual(5);
    expect(migration).toContain(
      "create function private.protect_last_organization_admin()",
    );
    expect(migration).toContain("pg_catalog.pg_advisory_xact_lock");
    expect(migration).toContain(
      "The last active approved organization Super Admin cannot be removed, deactivated, or demoted.",
    );
  });

  it("keeps policy helpers out of the exposed schema", () => {
    expect(migration).toContain("create schema if not exists private");
    expect(migration).not.toMatch(/create function public\./);
    expect(migration).not.toContain("project_belongs_to_organization");
    expect(migration).toContain(
      "revoke all on all functions in schema private from public",
    );
    for (const block of migration.matchAll(
      /security definer([\s\S]*?)(?=\n\$\$;)/g,
    ))
      expect(block[1]).toContain("set search_path = ''");
  });

  it("records redacted before-and-after audit history for tenancy and domain data", () => {
    expect(migration).toContain("before_data jsonb");
    expect(migration).toContain("after_data jsonb");
    expect(migration).toContain("transaction_id bigint");
    expect(migration).toContain("private.sanitize_audit_payload(old_data)");
    expect(migration).toContain("'password_hash'");
    expect(migration).toContain("'meter_photo'");
    for (const table of [
      "'organizations'",
      "'profiles'",
      "'projects'",
      "'organization_memberships'",
      "'project_memberships'",
    ])
      expect(migration).toContain(table);
    expect(migration).toContain(
      "revoke insert, update, delete on public.audit_events from authenticated",
    );
  });

  it("uses an atomic private material balance instead of an aggregate race", () => {
    expect(migration).toContain(
      "create table private.material_inventory_balances",
    );
    expect(migration).toContain(
      "create function private.apply_material_inventory_delta",
    );
    expect(migration).toContain(
      "on conflict (organization_id, project_id, material)",
    );
    expect(migration).toContain(
      "material_inventory_balances_nonnegative_check",
    );
    expect(migration).not.toContain(
      "assert_nonnegative_material_inventory",
    );
    expect(migration).toMatch(
      /from public\.store_items[\s\S]*id = new\.store_item_id[\s\S]*for update;/,
    );
  });

  it("keeps generated types and documentation aligned with remediation", () => {
    expect(databaseTypes).toContain(
      "Generated from the locally applied Supabase schema",
    );
    expect(databaseTypes).toContain(
      '"project_memberships_organization_membership_fk"',
    );
    expect(databaseTypes).toContain(
      '"custom_tracking_entries_definition_fk"',
    );
    expect(databaseTypes).toContain("before_data: Json | null");
    expect(databaseTypes).toContain("has_recorded_history: boolean");
    expect(schemaDocument).toContain(
      "Ordinary clients cannot hard-delete Custom Tracking entries",
    );
    expect(schemaDocument).toContain(
      "New access requests must be for `auth.uid()`",
    );
    expect(schemaDocument).toContain(
      "The former public `project_belongs_to_organization()` relationship oracle was removed.",
    );
  });
});
