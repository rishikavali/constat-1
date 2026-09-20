-- ConStat Phase 1: schema, integrity, audit metadata, and RLS only.
-- This migration intentionally does not seed data, create storage buckets,
-- change authentication flows, or connect the application repository.

create schema if not exists private;
revoke all on schema private from public;

create type public.membership_role as enum ('super_admin', 'employee');
create type public.membership_status as enum (
  'pending',
  'approved',
  'rejected',
  'inactive'
);
create type public.assignment_status as enum ('active', 'revoked');
create type public.request_status as enum ('pending', 'approved', 'rejected');
create type public.active_status as enum ('active', 'inactive');
create type public.project_status as enum ('active', 'on_hold', 'completed');
create type public.machine_type as enum (
  'excavator',
  'concrete_mixer',
  'tractor'
);
create type public.machine_status as enum ('active', 'maintenance', 'inactive');
create type public.attendance_status as enum ('present', 'absent');
create type public.material_kind as enum (
  'steel',
  'cement',
  'coarse_aggregate',
  'fine_aggregate'
);
create type public.material_transaction_type as enum ('received', 'consumed');
create type public.consumption_area as enum (
  'foundation',
  'structural',
  'super_structural'
);
create type public.work_status as enum ('started', 'ongoing', 'completed');
create type public.account_entry_type as enum ('expense', 'receipt');
create type public.payment_mode as enum (
  'cash',
  'upi',
  'bank_transfer',
  'cheque',
  'other'
);
create type public.issue_type as enum (
  'machinery_breakdown',
  'store_equipment_breakdown',
  'safety',
  'quality',
  'material',
  'site_condition',
  'other'
);
create type public.issue_severity as enum ('low', 'medium', 'high', 'critical');
create type public.issue_status as enum ('open', 'in_progress', 'resolved');
create type public.custom_tracking_data_type as enum (
  'number',
  'text',
  'yes_no',
  'date'
);
create type public.audit_action as enum ('insert', 'update', 'delete');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null,
  username text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_full_name_check check (
    btrim(full_name) <> '' and char_length(full_name) <= 100
  ),
  constraint profiles_username_check check (
    username = lower(username)
    and char_length(username) between 3 and 40
    and username ~ '^[a-z0-9_.-]+$'
  )
);

create unique index profiles_username_lower_key
  on public.profiles (lower(username));

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status public.active_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint organizations_name_check check (
    btrim(name) <> '' and char_length(name) <= 200
  )
);

create table public.organization_memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  profile_id uuid not null references public.profiles (id) on delete restrict,
  role public.membership_role not null,
  status public.membership_status not null default 'pending',
  approved_at timestamptz,
  approved_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint organization_memberships_unique unique (organization_id, profile_id)
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  name text not null,
  site_name text not null,
  location text not null,
  description text,
  start_date date not null,
  status public.project_status not null default 'active',
  next_account_number integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint projects_organization_id_id_key unique (organization_id, id),
  constraint projects_name_check check (btrim(name) <> '' and char_length(name) <= 200),
  constraint projects_site_name_check check (
    btrim(site_name) <> '' and char_length(site_name) <= 200
  ),
  constraint projects_location_check check (
    btrim(location) <> '' and char_length(location) <= 200
  ),
  constraint projects_description_check check (
    description is null or char_length(description) <= 2000
  ),
  constraint projects_next_account_number_check check (next_account_number > 0)
);

create table public.project_memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  profile_id uuid not null references public.profiles (id) on delete restrict,
  status public.assignment_status not null default 'active',
  granted_at timestamptz not null default now(),
  granted_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint project_memberships_project_fk
    foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint project_memberships_organization_membership_fk
    foreign key (organization_id, profile_id)
    references public.organization_memberships (organization_id, profile_id)
    on delete restrict,
  constraint project_memberships_unique unique (project_id, profile_id)
);

create table public.project_access_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  requested_by uuid not null references public.profiles (id) on delete restrict,
  status public.request_status not null default 'pending',
  optional_message text not null default '',
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint project_access_requests_project_fk
    foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint project_access_requests_organization_membership_fk
    foreign key (organization_id, requested_by)
    references public.organization_memberships (organization_id, profile_id)
    on delete restrict,
  constraint project_access_requests_message_check check (
    char_length(optional_message) <= 500
  ),
  constraint project_access_requests_resolution_check check (
    (status = 'pending' and resolved_at is null and resolved_by is null)
    or (status <> 'pending' and resolved_at is not null and resolved_by is not null)
  )
);

create unique index project_access_requests_one_pending_key
  on public.project_access_requests (project_id, requested_by)
  where status = 'pending';

create table public.machines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  name text not null,
  type public.machine_type not null,
  identification text,
  status public.machine_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint machines_project_fk foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint machines_project_identity_key unique (organization_id, project_id, id),
  constraint machines_name_check check (btrim(name) <> '' and char_length(name) <= 200),
  constraint machines_identification_check check (
    identification is null or char_length(identification) <= 2000
  )
);

create table public.diesel_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  machine_id uuid not null,
  record_date date not null,
  litres numeric(20, 6) not null,
  cost_per_litre numeric(20, 6) not null,
  meter_reading numeric(20, 6) not null,
  meter_photo text not null,
  bill_photo text,
  legacy_missing_bill boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint diesel_logs_project_fk foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint diesel_logs_machine_fk foreign key (organization_id, project_id, machine_id)
    references public.machines (organization_id, project_id, id) on delete restrict,
  constraint diesel_logs_litres_check check (litres > 0 and litres <= 1000000000),
  constraint diesel_logs_cost_check check (cost_per_litre > 0 and cost_per_litre <= 1000000000),
  constraint diesel_logs_meter_check check (meter_reading >= 0 and meter_reading <= 1000000000000),
  constraint diesel_logs_meter_photo_check check (
    btrim(meter_photo) <> '' and char_length(meter_photo) <= 450000
  ),
  constraint diesel_logs_bill_photo_check check (
    (legacy_missing_bill and bill_photo is null)
    or (not legacy_missing_bill and bill_photo is not null and btrim(bill_photo) <> '')
  ),
  constraint diesel_logs_bill_photo_size_check check (
    bill_photo is null or char_length(bill_photo) <= 450000
  ),
  constraint diesel_logs_notes_check check (notes is null or char_length(notes) <= 2000)
);

create table public.technical_employees (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  name text not null,
  designation text not null,
  employee_code text,
  status public.active_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint technical_employees_project_fk foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint technical_employees_project_identity_key unique (organization_id, project_id, id),
  constraint technical_employees_name_check check (btrim(name) <> '' and char_length(name) <= 200),
  constraint technical_employees_designation_check check (
    btrim(designation) <> '' and char_length(designation) <= 200
  ),
  constraint technical_employees_code_check check (
    employee_code is null or char_length(employee_code) <= 2000
  )
);

create table public.technical_attendance (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  employee_id uuid not null,
  record_date date not null,
  status public.attendance_status not null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint technical_attendance_project_fk foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint technical_attendance_employee_fk foreign key (organization_id, project_id, employee_id)
    references public.technical_employees (organization_id, project_id, id) on delete restrict,
  constraint technical_attendance_unique unique (project_id, employee_id, record_date),
  constraint technical_attendance_notes_check check (
    notes is null or char_length(notes) <= 2000
  )
);

create table public.labour_attendance (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  record_date date not null,
  labour_count integer not null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint labour_attendance_project_fk foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint labour_attendance_unique unique (project_id, record_date),
  constraint labour_attendance_count_check check (
    labour_count between 0 and 100000
  ),
  constraint labour_attendance_notes_check check (
    notes is null or char_length(notes) <= 2000
  )
);

create table public.material_transactions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  material public.material_kind not null,
  transaction_type public.material_transaction_type not null,
  quantity numeric(20, 6) not null,
  record_date date not null,
  supplier text,
  reference text,
  vehicle text,
  consumption_area public.consumption_area,
  legacy_area_missing boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint material_transactions_project_fk foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint material_transactions_quantity_check check (
    quantity > 0 and quantity <= 1000000000
  ),
  constraint material_transactions_area_check check (
    (
      material = 'steel'
      and transaction_type = 'consumed'
      and (consumption_area is not null or legacy_area_missing)
    )
    or (
      not (material = 'steel' and transaction_type = 'consumed')
      and consumption_area is null
      and not legacy_area_missing
    )
  ),
  constraint material_transactions_supplier_check check (
    supplier is null or char_length(supplier) <= 2000
  ),
  constraint material_transactions_reference_check check (
    reference is null or char_length(reference) <= 2000
  ),
  constraint material_transactions_vehicle_check check (
    vehicle is null or char_length(vehicle) <= 2000
  ),
  constraint material_transactions_notes_check check (
    notes is null or char_length(notes) <= 2000
  )
);

create table public.store_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  name text not null,
  category text,
  specification text,
  total_quantity numeric(20, 6) not null,
  unit text not null,
  status public.active_status not null default 'active',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint store_items_project_fk foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint store_items_project_identity_key unique (organization_id, project_id, id),
  constraint store_items_name_check check (btrim(name) <> '' and char_length(name) <= 200),
  constraint store_items_quantity_check check (
    total_quantity >= 0 and total_quantity <= 1000000000
  ),
  constraint store_items_unit_check check (btrim(unit) <> '' and char_length(unit) <= 200),
  constraint store_items_category_check check (category is null or char_length(category) <= 2000),
  constraint store_items_specification_check check (
    specification is null or char_length(specification) <= 2000
  ),
  constraint store_items_notes_check check (notes is null or char_length(notes) <= 2000)
);

create table public.store_usage (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  store_item_id uuid not null,
  record_date date not null,
  used boolean not null,
  quantity numeric(20, 6),
  team text,
  work_area text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint store_usage_project_fk foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint store_usage_item_fk foreign key (organization_id, project_id, store_item_id)
    references public.store_items (organization_id, project_id, id) on delete restrict,
  constraint store_usage_unique unique (project_id, store_item_id, record_date),
  constraint store_usage_quantity_check check (
    quantity is null or (quantity > 0 and quantity <= 1000000000)
  ),
  constraint store_usage_unused_check check (
    used or (quantity is null and team is null and work_area is null)
  ),
  constraint store_usage_team_check check (team is null or char_length(team) <= 2000),
  constraint store_usage_work_area_check check (
    work_area is null or char_length(work_area) <= 2000
  ),
  constraint store_usage_notes_check check (notes is null or char_length(notes) <= 2000)
);

create table public.work_activities (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  name text not null,
  default_unit text,
  status public.active_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint work_activities_project_fk foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint work_activities_project_identity_key unique (organization_id, project_id, id),
  constraint work_activities_name_check check (
    btrim(name) <> '' and char_length(name) <= 200
  ),
  constraint work_activities_unit_check check (
    default_unit is null or char_length(default_unit) <= 2000
  )
);

create unique index work_activities_project_name_key
  on public.work_activities (project_id, lower(name));

create table public.work_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  activity_id uuid not null,
  record_date date not null,
  location text,
  quantity numeric(20, 6),
  unit text,
  description text not null,
  status public.work_status not null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint work_logs_project_fk foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint work_logs_activity_fk foreign key (organization_id, project_id, activity_id)
    references public.work_activities (organization_id, project_id, id) on delete restrict,
  constraint work_logs_quantity_check check (
    quantity is null or (quantity > 0 and quantity <= 1000000000)
  ),
  constraint work_logs_unit_check check (
    (quantity is null) or (unit is not null and btrim(unit) <> '')
  ),
  constraint work_logs_description_check check (
    btrim(description) <> '' and char_length(description) <= 2000
  ),
  constraint work_logs_location_check check (location is null or char_length(location) <= 2000),
  constraint work_logs_notes_check check (notes is null or char_length(notes) <= 2000)
);

create table public.account_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  name text not null,
  status public.active_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint account_categories_project_fk foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint account_categories_project_identity_key unique (organization_id, project_id, id),
  constraint account_categories_name_check check (
    btrim(name) <> '' and char_length(name) <= 200
  )
);

create unique index account_categories_project_name_key
  on public.account_categories (project_id, lower(name));

create table public.account_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  entry_number text not null default 'AUTO',
  record_date date not null,
  entry_type public.account_entry_type not null,
  category_id uuid not null,
  description text not null,
  amount numeric(20, 6) not null,
  payment_mode public.payment_mode not null,
  party text not null,
  reference text,
  photo text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint account_entries_project_fk foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint account_entries_category_fk foreign key (organization_id, project_id, category_id)
    references public.account_categories (organization_id, project_id, id) on delete restrict,
  constraint account_entries_unique unique (project_id, entry_number),
  constraint account_entries_number_check check (entry_number ~ '^SITE-[0-9]+$'),
  constraint account_entries_description_check check (
    btrim(description) <> '' and char_length(description) <= 2000
  ),
  constraint account_entries_amount_check check (amount > 0 and amount <= 1000000000),
  constraint account_entries_party_check check (btrim(party) <> '' and char_length(party) <= 200),
  constraint account_entries_reference_check check (
    reference is null or char_length(reference) <= 2000
  ),
  constraint account_entries_photo_check check (
    photo is null or char_length(photo) <= 450000
  ),
  constraint account_entries_notes_check check (notes is null or char_length(notes) <= 2000)
);

create table public.site_issues (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  record_date date not null,
  recorded_time time,
  type public.issue_type not null,
  title text not null,
  description text not null,
  severity public.issue_severity not null,
  status public.issue_status not null,
  machine_id uuid,
  store_item_id uuid,
  location text,
  reported_by_name text,
  photo text,
  resolution_notes text,
  resolved_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint site_issues_project_fk foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint site_issues_machine_fk foreign key (organization_id, project_id, machine_id)
    references public.machines (organization_id, project_id, id) on delete restrict,
  constraint site_issues_store_item_fk foreign key (organization_id, project_id, store_item_id)
    references public.store_items (organization_id, project_id, id) on delete restrict,
  constraint site_issues_title_check check (btrim(title) <> '' and char_length(title) <= 200),
  constraint site_issues_description_check check (
    btrim(description) <> '' and char_length(description) <= 2000
  ),
  constraint site_issues_resolution_check check (
    (status = 'resolved' and resolved_date is not null and resolved_date >= record_date)
    or (status <> 'resolved' and resolved_date is null)
  ),
  constraint site_issues_location_check check (location is null or char_length(location) <= 2000),
  constraint site_issues_reported_by_check check (
    reported_by_name is null or char_length(reported_by_name) <= 2000
  ),
  constraint site_issues_photo_check check (photo is null or char_length(photo) <= 450000),
  constraint site_issues_resolution_notes_check check (
    resolution_notes is null or char_length(resolution_notes) <= 2000
  )
);

create table public.concrete_consumption (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  record_date date not null,
  quantity numeric(20, 6) not null,
  consumption_area public.consumption_area not null,
  grade text,
  pour_location text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint concrete_consumption_project_fk foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint concrete_consumption_quantity_check check (
    quantity > 0 and quantity <= 1000000000
  ),
  constraint concrete_consumption_grade_check check (grade is null or char_length(grade) <= 2000),
  constraint concrete_consumption_location_check check (
    pour_location is null or char_length(pour_location) <= 2000
  ),
  constraint concrete_consumption_notes_check check (
    notes is null or char_length(notes) <= 2000
  )
);

create table public.custom_tracking_definitions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  name text not null,
  description text,
  data_type public.custom_tracking_data_type not null,
  unit text,
  show_on_dashboard boolean not null default false,
  status public.active_status not null default 'active',
  has_recorded_history boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint custom_tracking_definitions_project_fk
    foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint custom_tracking_definitions_project_identity_key
    unique (organization_id, project_id, id),
  constraint custom_tracking_definitions_name_check check (
    btrim(name) <> '' and char_length(name) <= 200
  ),
  constraint custom_tracking_definitions_description_check check (
    description is null or char_length(description) <= 2000
  ),
  constraint custom_tracking_definitions_unit_check check (
    unit is null or (btrim(unit) <> '' and char_length(unit) <= 50)
  ),
  constraint custom_tracking_definitions_type_options_check check (
    (data_type = 'number') or (unit is null and not show_on_dashboard)
  ),
  constraint custom_tracking_definitions_active_dashboard_check check (
    status = 'active' or not show_on_dashboard
  )
);

create unique index custom_tracking_definitions_project_name_key
  on public.custom_tracking_definitions (project_id, lower(name));

create table public.custom_tracking_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  definition_id uuid not null,
  record_date date not null,
  number_value numeric(24, 6),
  text_value text,
  boolean_value boolean,
  date_value date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  updated_by uuid references auth.users (id) on delete set null default auth.uid(),
  constraint custom_tracking_entries_project_fk
    foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint custom_tracking_entries_definition_fk
    foreign key (organization_id, project_id, definition_id)
    references public.custom_tracking_definitions (organization_id, project_id, id)
    on delete restrict,
  constraint custom_tracking_entries_unique unique (
    project_id, definition_id, record_date
  ),
  constraint custom_tracking_entries_one_value_check check (
    pg_catalog.num_nonnulls(number_value, text_value, boolean_value, date_value) = 1
  ),
  constraint custom_tracking_entries_number_check check (
    number_value is null or abs(number_value) <= 1000000000000
  ),
  constraint custom_tracking_entries_text_check check (
    text_value is null or (btrim(text_value) <> '' and char_length(text_value) <= 2000)
  )
);

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations (id) on delete restrict,
  project_id uuid,
  table_name text not null,
  record_id uuid not null,
  action public.audit_action not null,
  actor_id uuid,
  changed_fields text[] not null default '{}',
  before_data jsonb,
  after_data jsonb,
  transaction_id bigint not null default txid_current(),
  occurred_at timestamptz not null default now(),
  constraint audit_events_table_name_check check (
    btrim(table_name) <> '' and char_length(table_name) <= 100
  ),
  constraint audit_events_project_fk
    foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint audit_events_project_scope_check check (
    project_id is null or organization_id is not null
  ),
  constraint audit_events_payload_check check (
    (action = 'insert' and before_data is null and after_data is not null)
    or (action = 'update' and before_data is not null and after_data is not null)
    or (action = 'delete' and before_data is not null and after_data is null)
  )
);

-- Internal derived state used only to serialize and validate material stock.
-- Atomic UPSERTs on this row prevent simultaneous writes from both consuming
-- the same available quantity. It is intentionally outside the exposed schema.
create table private.material_inventory_balances (
  organization_id uuid not null,
  project_id uuid not null,
  material public.material_kind not null,
  available_quantity numeric(20, 6) not null default 0,
  constraint material_inventory_balances_pkey
    primary key (organization_id, project_id, material),
  constraint material_inventory_balances_project_fk
    foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete restrict,
  constraint material_inventory_balances_nonnegative_check
    check (available_quantity >= 0)
);

revoke all on table private.material_inventory_balances from public;

create index organization_memberships_profile_idx
  on public.organization_memberships (profile_id, status);
create index projects_organization_status_idx
  on public.projects (organization_id, status);
create index project_memberships_profile_idx
  on public.project_memberships (profile_id, status);
create index project_memberships_project_idx
  on public.project_memberships (project_id, status);
create index project_access_requests_org_status_idx
  on public.project_access_requests (organization_id, status, created_at desc);
create index machines_project_status_idx on public.machines (project_id, status);
create index diesel_logs_project_date_idx on public.diesel_logs (project_id, record_date desc);
create index diesel_logs_machine_date_idx on public.diesel_logs (machine_id, record_date desc);
create index technical_employees_project_status_idx
  on public.technical_employees (project_id, status);
create index technical_attendance_project_date_idx
  on public.technical_attendance (project_id, record_date desc);
create index labour_attendance_project_date_idx
  on public.labour_attendance (project_id, record_date desc);
create index material_transactions_project_material_date_idx
  on public.material_transactions (project_id, material, record_date desc);
create index store_items_project_status_idx on public.store_items (project_id, status);
create index store_usage_project_date_idx on public.store_usage (project_id, record_date desc);
create index work_activities_project_status_idx
  on public.work_activities (project_id, status);
create index work_logs_project_date_idx on public.work_logs (project_id, record_date desc);
create index work_logs_activity_date_idx on public.work_logs (activity_id, record_date desc);
create index account_categories_project_status_idx
  on public.account_categories (project_id, status);
create index account_entries_project_date_idx
  on public.account_entries (project_id, record_date desc);
create index account_entries_category_date_idx
  on public.account_entries (category_id, record_date desc);
create index site_issues_project_status_date_idx
  on public.site_issues (project_id, status, record_date desc);
create index concrete_consumption_project_date_idx
  on public.concrete_consumption (project_id, record_date desc);
create index custom_tracking_definitions_project_status_idx
  on public.custom_tracking_definitions (project_id, status);
create index custom_tracking_entries_project_date_idx
  on public.custom_tracking_entries (project_id, record_date desc);
create index custom_tracking_entries_definition_date_idx
  on public.custom_tracking_entries (definition_id, record_date desc);
create index audit_events_org_time_idx
  on public.audit_events (organization_id, occurred_at desc);
create index audit_events_project_time_idx
  on public.audit_events (project_id, occurred_at desc);
create index audit_events_record_idx
  on public.audit_events (table_name, record_id, occurred_at desc);

create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;

create function private.protect_project_organization()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.organization_id is distinct from old.organization_id then
    raise exception 'A project cannot be moved to another organization.';
  end if;
  return new;
end;
$$;

create function private.protect_organization_membership_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.organization_id is distinct from old.organization_id
    or new.profile_id is distinct from old.profile_id
  then
    raise exception 'An organization membership cannot be reassigned.';
  end if;
  return new;
end;
$$;

create function private.protect_project_membership_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.organization_id is distinct from old.organization_id
    or new.project_id is distinct from old.project_id
    or new.profile_id is distinct from old.profile_id
  then
    raise exception 'A project membership cannot be reassigned.';
  end if;
  return new;
end;
$$;

create function private.protect_access_request_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.organization_id is distinct from old.organization_id
    or new.project_id is distinct from old.project_id
    or new.requested_by is distinct from old.requested_by
  then
    raise exception 'A project access request cannot be reassigned.';
  end if;
  return new;
end;
$$;

create function private.validate_access_request_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    if actor is not null and (
      new.requested_by is distinct from actor
      or new.status <> 'pending'
      or new.resolved_at is not null
      or new.resolved_by is not null
    ) then
      raise exception 'A new project access request must be pending and unresolved for the current user.';
    end if;
    return new;
  end if;

  if actor is not null then
    if old.status <> 'pending' or new.status not in ('approved', 'rejected') then
      raise exception 'Only a pending project access request can be approved or rejected.';
    end if;
    if new.optional_message is distinct from old.optional_message then
      raise exception 'The original project access request message cannot be changed.';
    end if;
    new.resolved_by := actor;
    new.resolved_at := now();
  end if;
  return new;
end;
$$;

create function private.protect_last_organization_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_organization_id uuid;
  was_active_admin boolean := false;
  remains_active_admin boolean := false;
  other_active_admins integer;
begin
  target_organization_id := case
    when tg_op = 'DELETE' then old.organization_id
    else new.organization_id
  end;

  -- Every membership mutation for an organization takes the same transaction
  -- lock. Concurrent demotions/deletions therefore cannot both observe the
  -- other administrator as still active.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'constat:last-organization-admin:' || target_organization_id::text,
      0
    )
  );

  if tg_op in ('UPDATE', 'DELETE') then
    was_active_admin := old.role = 'super_admin' and old.status = 'approved';
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    remains_active_admin := new.role = 'super_admin' and new.status = 'approved';
  end if;

  if was_active_admin and not remains_active_admin then
    select count(*) into other_active_admins
    from public.organization_memberships membership
    where membership.organization_id = target_organization_id
      and membership.id <> old.id
      and membership.role = 'super_admin'
      and membership.status = 'approved';

    if other_active_admins = 0 then
      raise exception 'The last active approved organization Super Admin cannot be removed, deactivated, or demoted.';
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create function private.protect_project_record_scope()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.organization_id is distinct from old.organization_id
    or new.project_id is distinct from old.project_id
  then
    raise exception 'A project record cannot be moved to another project.';
  end if;
  return new;
end;
$$;

create function private.set_audit_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    if actor is not null then
      new.created_by := actor;
      new.updated_by := actor;
    end if;
    new.created_at := coalesce(new.created_at, now());
    new.updated_at := coalesce(new.updated_at, new.created_at);
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    new.updated_at := now();
    if actor is not null then
      new.updated_by := actor;
    elsif new.updated_by is null then
      new.updated_by := old.updated_by;
    end if;
  end if;
  return new;
end;
$$;

create function private.assign_account_entry_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  sequence_number integer;
begin
  if tg_op = 'UPDATE' then
    new.entry_number := old.entry_number;
    return new;
  end if;

  if auth.uid() is not null
    or new.entry_number is null
    or btrim(new.entry_number) in ('', 'AUTO')
  then
    update public.projects
    set next_account_number = next_account_number + 1
    where id = new.project_id and organization_id = new.organization_id
    returning next_account_number - 1 into sequence_number;

    if sequence_number is null then
      raise exception 'The selected project does not exist.';
    end if;
    new.entry_number := 'SITE-' || lpad(sequence_number::text, 4, '0');
  end if;
  return new;
end;
$$;

create function private.normalize_issue_resolution()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'resolved' then
    new.resolved_date := coalesce(new.resolved_date, current_date);
  else
    new.resolved_date := null;
  end if;
  return new;
end;
$$;

create function private.apply_material_inventory_delta(
  target_organization_id uuid,
  target_project_id uuid,
  target_material public.material_kind,
  quantity_delta numeric
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  resulting_quantity numeric;
begin
  insert into private.material_inventory_balances (
    organization_id,
    project_id,
    material,
    available_quantity
  ) values (
    target_organization_id,
    target_project_id,
    target_material,
    quantity_delta
  )
  on conflict (organization_id, project_id, material)
  do update set
    available_quantity =
      private.material_inventory_balances.available_quantity
      + excluded.available_quantity
  returning available_quantity into resulting_quantity;

  if resulting_quantity < 0 then
    raise exception 'Material inventory cannot fall below zero.';
  end if;
end;
$$;

create function private.maintain_material_inventory()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_delta numeric;
  new_delta numeric;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    old_delta := case
      when old.transaction_type = 'received' then -old.quantity
      else old.quantity
    end;
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    new_delta := case
      when new.transaction_type = 'received' then new.quantity
      else -new.quantity
    end;
  end if;

  if tg_op = 'UPDATE'
    and old.organization_id = new.organization_id
    and old.project_id = new.project_id
    and old.material = new.material
  then
    perform private.apply_material_inventory_delta(
      new.organization_id,
      new.project_id,
      new.material,
      old_delta + new_delta
    );
  else
    if tg_op in ('UPDATE', 'DELETE') then
      perform private.apply_material_inventory_delta(
        old.organization_id,
        old.project_id,
        old.material,
        old_delta
      );
    end if;
    if tg_op in ('INSERT', 'UPDATE') then
      perform private.apply_material_inventory_delta(
        new.organization_id,
        new.project_id,
        new.material,
        new_delta
      );
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create function private.validate_store_quantity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owned numeric;
  largest_recorded_usage numeric;
begin
  if tg_table_name = 'store_usage' then
    select total_quantity into owned
    from public.store_items
    where organization_id = new.organization_id
      and project_id = new.project_id
      and id = new.store_item_id
    for update;
    if new.quantity is not null and new.quantity > owned then
      raise exception 'Store usage cannot exceed owned inventory.';
    end if;
  elsif tg_op = 'UPDATE' and new.total_quantity is distinct from old.total_quantity then
    select coalesce(max(quantity), 0) into largest_recorded_usage
    from public.store_usage
    where organization_id = new.organization_id
      and project_id = new.project_id
      and store_item_id = new.id;
    if new.total_quantity < largest_recorded_usage then
      raise exception 'Owned inventory cannot be reduced below recorded usage.';
    end if;
  end if;
  return new;
end;
$$;

create function private.protect_custom_tracking_definition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  has_history boolean;
begin
  select old.has_recorded_history or exists (
    select 1 from public.custom_tracking_entries
    where definition_id = old.id
  ) into has_history;

  if tg_op = 'DELETE' then
    if has_history then
      raise exception 'Definitions with historical entries must be deactivated, not deleted.';
    end if;
    return old;
  end if;

  if has_history and (
    new.data_type is distinct from old.data_type
    or coalesce(new.unit, '') is distinct from coalesce(old.unit, '')
  ) then
    raise exception 'Type and unit cannot change after values have been recorded.';
  end if;
  if old.has_recorded_history and not new.has_recorded_history then
    raise exception 'Recorded-history state cannot be cleared.';
  end if;
  return new;
end;
$$;

create function private.mark_custom_tracking_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.custom_tracking_definitions
  set has_recorded_history = true
  where id = new.definition_id
    and organization_id = new.organization_id
    and project_id = new.project_id
    and not has_recorded_history;
  return new;
end;
$$;

create function private.validate_custom_tracking_entry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  definition_type public.custom_tracking_data_type;
  definition_status public.active_status;
begin
  if tg_op = 'UPDATE' and (
    new.organization_id is distinct from old.organization_id
    or new.project_id is distinct from old.project_id
    or new.definition_id is distinct from old.definition_id
  ) then
    raise exception 'The definition cannot change on an existing custom tracking entry.';
  end if;

  select data_type, status into definition_type, definition_status
  from public.custom_tracking_definitions
  where organization_id = new.organization_id
    and project_id = new.project_id
    and id = new.definition_id;

  if definition_type is null then
    raise exception 'The custom tracking definition must belong to this project.';
  end if;
  if tg_op = 'INSERT' and definition_status <> 'active' then
    raise exception 'Inactive custom tracking definitions cannot accept new entries.';
  end if;
  if definition_type = 'number' and new.number_value is null then
    raise exception 'This custom tracking entry requires a number value.';
  elsif definition_type = 'text' and new.text_value is null then
    raise exception 'This custom tracking entry requires a text value.';
  elsif definition_type = 'yes_no' and new.boolean_value is null then
    raise exception 'This custom tracking entry requires a yes/no value.';
  elsif definition_type = 'date' and new.date_value is null then
    raise exception 'This custom tracking entry requires a date value.';
  end if;
  return new;
end;
$$;

create function private.sanitize_audit_payload(payload jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  sanitized jsonb;
  media_column text;
begin
  if payload is null then return null; end if;

  sanitized := payload - array[
    'password',
    'password_hash',
    'encrypted_password',
    'confirmation_token',
    'recovery_token',
    'access_token',
    'refresh_token',
    'meter_photo',
    'bill_photo',
    'photo'
  ];

  foreach media_column in array array['meter_photo', 'bill_photo', 'photo'] loop
    if payload ? media_column then
      sanitized := sanitized || pg_catalog.jsonb_build_object(
        media_column || '_present',
        coalesce(nullif(payload ->> media_column, ''), '') <> ''
      );
    end if;
  end loop;
  return sanitized;
end;
$$;

create function private.capture_audit_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_data jsonb;
  new_data jsonb;
  row_data jsonb;
  previous_data jsonb;
  event_organization_id uuid;
  event_project_id uuid;
  event_record_id uuid;
  event_actor_id uuid;
  fields text[] := '{}';
begin
  if tg_op <> 'INSERT' then old_data := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then new_data := to_jsonb(new); end if;
  row_data := coalesce(new_data, old_data);
  previous_data := coalesce(old_data, '{}'::jsonb);
  event_record_id := (row_data ->> 'id')::uuid;
  event_organization_id := nullif(row_data ->> 'organization_id', '')::uuid;
  event_project_id := nullif(row_data ->> 'project_id', '')::uuid;

  if tg_table_name = 'organizations' then
    event_organization_id := event_record_id;
  elsif tg_table_name = 'projects' then
    event_project_id := event_record_id;
  end if;

  if event_organization_id is null and event_project_id is not null then
    select organization_id into event_organization_id
    from public.projects where id = event_project_id;
  end if;

  event_actor_id := coalesce(
    auth.uid(),
    nullif(row_data ->> 'updated_by', '')::uuid,
    nullif(row_data ->> 'created_by', '')::uuid
  );

  if tg_op in ('INSERT', 'DELETE') then
    select coalesce(array_agg(key order by key), '{}') into fields
    from jsonb_object_keys(row_data - array[
      'created_at', 'updated_at', 'created_by', 'updated_by'
    ]) as keys(key);
  elsif tg_op = 'UPDATE' then
    select coalesce(array_agg(entry.key order by entry.key), '{}') into fields
    from jsonb_each(row_data) as entry
    where (previous_data -> entry.key) is distinct from entry.value
      and entry.key not in ('updated_at', 'updated_by');
  end if;

  if tg_table_name = 'profiles' then
    insert into public.audit_events (
      organization_id,
      project_id,
      table_name,
      record_id,
      action,
      actor_id,
      changed_fields,
      before_data,
      after_data
    )
    select
      membership.organization_id,
      null,
      tg_table_name,
      event_record_id,
      lower(tg_op)::public.audit_action,
      event_actor_id,
      fields,
      private.sanitize_audit_payload(old_data),
      private.sanitize_audit_payload(new_data)
    from public.organization_memberships membership
    where membership.profile_id = event_record_id;

    if not found then
      insert into public.audit_events (
        organization_id,
        project_id,
        table_name,
        record_id,
        action,
        actor_id,
        changed_fields,
        before_data,
        after_data
      ) values (
        null,
        null,
        tg_table_name,
        event_record_id,
        lower(tg_op)::public.audit_action,
        event_actor_id,
        fields,
        private.sanitize_audit_payload(old_data),
        private.sanitize_audit_payload(new_data)
      );
    end if;
  else
    insert into public.audit_events (
    organization_id,
    project_id,
    table_name,
    record_id,
    action,
    actor_id,
    changed_fields,
    before_data,
    after_data
  ) values (
    event_organization_id,
    event_project_id,
    tg_table_name,
    event_record_id,
    lower(tg_op)::public.audit_action,
    event_actor_id,
    fields,
    private.sanitize_audit_payload(old_data),
    private.sanitize_audit_payload(new_data)
    );
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function private.set_updated_at();

create trigger projects_protect_organization
before update on public.projects
for each row execute function private.protect_project_organization();

create trigger organization_memberships_protect_identity
before update on public.organization_memberships
for each row execute function private.protect_organization_membership_identity();

create trigger organization_memberships_protect_last_admin
before insert or update or delete on public.organization_memberships
for each row execute function private.protect_last_organization_admin();

create trigger project_memberships_protect_identity
before update on public.project_memberships
for each row execute function private.protect_project_membership_identity();

create trigger project_access_requests_protect_identity
before update on public.project_access_requests
for each row execute function private.protect_access_request_identity();

create trigger project_access_requests_validate_transition
before insert or update on public.project_access_requests
for each row execute function private.validate_access_request_transition();

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'machines',
    'diesel_logs',
    'technical_employees',
    'technical_attendance',
    'labour_attendance',
    'material_transactions',
    'store_items',
    'store_usage',
    'work_activities',
    'work_logs',
    'account_categories',
    'account_entries',
    'site_issues',
    'concrete_consumption',
    'custom_tracking_definitions',
    'custom_tracking_entries'
  ] loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function private.protect_project_record_scope()',
      table_name || '_protect_project_scope',
      table_name
    );
  end loop;
end;
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'organizations',
    'organization_memberships',
    'projects',
    'project_memberships',
    'project_access_requests',
    'machines',
    'diesel_logs',
    'technical_employees',
    'technical_attendance',
    'labour_attendance',
    'material_transactions',
    'store_items',
    'store_usage',
    'work_activities',
    'work_logs',
    'account_categories',
    'account_entries',
    'site_issues',
    'concrete_consumption',
    'custom_tracking_definitions',
    'custom_tracking_entries'
  ] loop
    execute format(
      'create trigger %I before insert or update on public.%I for each row execute function private.set_audit_fields()',
      table_name || '_set_audit_fields',
      table_name
    );
  end loop;
end;
$$;

create trigger account_entries_assign_number
before insert or update on public.account_entries
for each row execute function private.assign_account_entry_number();

create trigger site_issues_normalize_resolution
before insert or update on public.site_issues
for each row execute function private.normalize_issue_resolution();

create trigger material_transactions_maintain_inventory
after insert or update or delete on public.material_transactions
for each row execute function private.maintain_material_inventory();

create trigger store_usage_validate_quantity
before insert or update on public.store_usage
for each row execute function private.validate_store_quantity();

create trigger store_items_validate_quantity
before update on public.store_items
for each row execute function private.validate_store_quantity();

create trigger custom_tracking_definitions_protect_history
before update or delete on public.custom_tracking_definitions
for each row execute function private.protect_custom_tracking_definition();

create trigger custom_tracking_entries_validate
before insert or update on public.custom_tracking_entries
for each row execute function private.validate_custom_tracking_entry();

create trigger custom_tracking_entries_mark_history
after insert on public.custom_tracking_entries
for each row execute function private.mark_custom_tracking_history();

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'organizations',
    'profiles',
    'organization_memberships',
    'projects',
    'project_memberships',
    'project_access_requests',
    'machines',
    'diesel_logs',
    'technical_employees',
    'technical_attendance',
    'labour_attendance',
    'material_transactions',
    'store_items',
    'store_usage',
    'work_activities',
    'work_logs',
    'account_categories',
    'account_entries',
    'site_issues',
    'concrete_consumption',
    'custom_tracking_definitions',
    'custom_tracking_entries'
  ] loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function private.capture_audit_event()',
      table_name || '_capture_audit_event',
      table_name
    );
  end loop;
end;
$$;

create function private.is_organization_member(target_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_memberships membership
    join public.organizations organization
      on organization.id = membership.organization_id
     and organization.status = 'active'
    where membership.organization_id = target_organization_id
      and membership.profile_id = auth.uid()
      and membership.status = 'approved'
  );
$$;

create function private.is_organization_admin(target_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_memberships membership
    join public.organizations organization
      on organization.id = membership.organization_id
     and organization.status = 'active'
    where membership.organization_id = target_organization_id
      and membership.profile_id = auth.uid()
      and membership.status = 'approved'
      and membership.role = 'super_admin'
  );
$$;

create function private.can_manage_organization(target_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_memberships membership
    where membership.organization_id = target_organization_id
      and membership.profile_id = auth.uid()
      and membership.status = 'approved'
      and membership.role = 'super_admin'
  );
$$;

create function private.can_access_project(target_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.projects project
    join public.organizations organization
      on organization.id = project.organization_id
     and organization.status = 'active'
    join public.organization_memberships organization_membership
      on organization_membership.organization_id = project.organization_id
     and organization_membership.profile_id = auth.uid()
     and organization_membership.status = 'approved'
    left join public.project_memberships project_membership
      on project_membership.project_id = project.id
     and project_membership.profile_id = auth.uid()
     and project_membership.status = 'active'
    where project.id = target_project_id
      and (
        organization_membership.role = 'super_admin'
        or project_membership.id is not null
      )
  );
$$;

create function private.is_project_admin(target_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.projects project
    join public.organizations organization
      on organization.id = project.organization_id
     and organization.status = 'active'
    join public.organization_memberships membership
      on membership.organization_id = project.organization_id
    where project.id = target_project_id
      and membership.profile_id = auth.uid()
      and membership.status = 'approved'
      and membership.role = 'super_admin'
  );
$$;

create function private.can_view_profile(target_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select target_profile_id = auth.uid() or exists (
    select 1
    from public.organization_memberships administrator
    join public.organizations organization
      on organization.id = administrator.organization_id
     and organization.status = 'active'
    join public.organization_memberships target
      on target.organization_id = administrator.organization_id
     and target.profile_id = target_profile_id
    where administrator.profile_id = auth.uid()
      and administrator.status = 'approved'
      and administrator.role = 'super_admin'
  );
$$;

create function private.can_request_project(
  target_project_id uuid,
  target_organization_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.projects project
    join public.organizations organization
      on organization.id = project.organization_id
     and organization.status = 'active'
    join public.organization_memberships membership
      on membership.organization_id = organization.id
     and membership.profile_id = auth.uid()
     and membership.status = 'approved'
     and membership.role = 'employee'
    where project.id = target_project_id
      and project.organization_id = target_organization_id
  );
$$;

alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_memberships enable row level security;
alter table public.projects enable row level security;
alter table public.project_memberships enable row level security;
alter table public.project_access_requests enable row level security;
alter table public.audit_events enable row level security;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'machines',
    'diesel_logs',
    'technical_employees',
    'technical_attendance',
    'labour_attendance',
    'material_transactions',
    'store_items',
    'store_usage',
    'work_activities',
    'work_logs',
    'account_categories',
    'account_entries',
    'site_issues',
    'concrete_consumption',
    'custom_tracking_definitions',
    'custom_tracking_entries'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
  end loop;
end;
$$;

create policy profiles_select
on public.profiles for select
to authenticated
using (private.can_view_profile(id));

create policy profiles_insert_self
on public.profiles for insert
to authenticated
with check (id = auth.uid());

create policy profiles_update_self
on public.profiles for update
to authenticated
using (id = auth.uid())
with check (id = auth.uid());

create policy organizations_select
on public.organizations for select
to authenticated
using (
  private.is_organization_member(id)
  or private.can_manage_organization(id)
);

create policy organizations_update_admin
on public.organizations for update
to authenticated
using (private.can_manage_organization(id))
with check (private.can_manage_organization(id));

create policy organization_memberships_select
on public.organization_memberships for select
to authenticated
using (
  profile_id = auth.uid()
  or private.can_manage_organization(organization_id)
);

create policy organization_memberships_insert_admin
on public.organization_memberships for insert
to authenticated
with check (private.can_manage_organization(organization_id));

create policy organization_memberships_update_admin
on public.organization_memberships for update
to authenticated
using (private.can_manage_organization(organization_id))
with check (private.can_manage_organization(organization_id));

create policy organization_memberships_delete_admin
on public.organization_memberships for delete
to authenticated
using (private.can_manage_organization(organization_id));

create policy projects_select
on public.projects for select
to authenticated
using (private.can_access_project(id));

create policy projects_insert_admin
on public.projects for insert
to authenticated
with check (private.is_organization_admin(organization_id));

create policy projects_update_admin
on public.projects for update
to authenticated
using (private.is_project_admin(id))
with check (private.is_organization_admin(organization_id));

create policy project_memberships_select
on public.project_memberships for select
to authenticated
using (
  (profile_id = auth.uid() and private.is_organization_member(organization_id))
  or private.is_project_admin(project_id)
);

create policy project_memberships_insert_admin
on public.project_memberships for insert
to authenticated
with check (private.is_project_admin(project_id));

create policy project_memberships_update_admin
on public.project_memberships for update
to authenticated
using (private.is_project_admin(project_id))
with check (private.is_project_admin(project_id));

create policy project_memberships_delete_admin
on public.project_memberships for delete
to authenticated
using (private.is_project_admin(project_id));

create policy project_access_requests_select
on public.project_access_requests for select
to authenticated
using (
  (requested_by = auth.uid() and private.is_organization_member(organization_id))
  or private.is_organization_admin(organization_id)
);

create policy project_access_requests_insert_self
on public.project_access_requests for insert
to authenticated
with check (
  requested_by = auth.uid()
  and created_by = auth.uid()
  and status = 'pending'
  and resolved_at is null
  and resolved_by is null
  and private.can_request_project(project_id, organization_id)
);

create policy project_access_requests_update_admin
on public.project_access_requests for update
to authenticated
using (private.is_organization_admin(organization_id))
with check (
  private.is_organization_admin(organization_id)
  and status in ('approved', 'rejected')
  and resolved_at is not null
  and resolved_by = auth.uid()
);

create policy audit_events_select_admin
on public.audit_events for select
to authenticated
using (private.is_organization_admin(organization_id));

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'machines',
    'technical_employees',
    'store_items',
    'work_activities',
    'account_categories',
    'custom_tracking_definitions'
  ] loop
    execute format(
      'create policy %I on public.%I for select to authenticated using (private.can_access_project(project_id))',
      table_name || '_select', table_name
    );
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (private.is_project_admin(project_id))',
      table_name || '_insert_admin', table_name
    );
    execute format(
      'create policy %I on public.%I for update to authenticated using (private.is_project_admin(project_id)) with check (private.is_project_admin(project_id))',
      table_name || '_update_admin', table_name
    );
    execute format(
      'create policy %I on public.%I for delete to authenticated using (private.is_project_admin(project_id))',
      table_name || '_delete_admin', table_name
    );
  end loop;
end;
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'diesel_logs',
    'technical_attendance',
    'labour_attendance',
    'material_transactions',
    'store_usage',
    'work_logs',
    'account_entries',
    'site_issues',
    'concrete_consumption'
  ] loop
    execute format(
      'create policy %I on public.%I for select to authenticated using (private.can_access_project(project_id))',
      table_name || '_select', table_name
    );
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (private.can_access_project(project_id))',
      table_name || '_insert', table_name
    );
    execute format(
      'create policy %I on public.%I for update to authenticated using (private.can_access_project(project_id)) with check (private.can_access_project(project_id))',
      table_name || '_update', table_name
    );
    execute format(
      'create policy %I on public.%I for delete to authenticated using (private.can_access_project(project_id))',
      table_name || '_delete', table_name
    );
  end loop;
end;
$$;

create policy custom_tracking_entries_select
on public.custom_tracking_entries for select
to authenticated
using (private.can_access_project(project_id));

create policy custom_tracking_entries_insert
on public.custom_tracking_entries for insert
to authenticated
with check (private.can_access_project(project_id));

create policy custom_tracking_entries_update
on public.custom_tracking_entries for update
to authenticated
using (private.can_access_project(project_id))
with check (private.can_access_project(project_id));

revoke all on all functions in schema private from public;
revoke all on all tables in schema private from public, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.is_organization_member(uuid) to authenticated;
grant execute on function private.is_organization_admin(uuid) to authenticated;
grant execute on function private.can_manage_organization(uuid) to authenticated;
grant execute on function private.can_access_project(uuid) to authenticated;
grant execute on function private.is_project_admin(uuid) to authenticated;
grant execute on function private.can_view_profile(uuid) to authenticated;
grant execute on function private.can_request_project(uuid, uuid) to authenticated;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles',
    'organizations',
    'organization_memberships',
    'projects',
    'project_memberships',
    'project_access_requests',
    'machines',
    'diesel_logs',
    'technical_employees',
    'technical_attendance',
    'labour_attendance',
    'material_transactions',
    'store_items',
    'store_usage',
    'work_activities',
    'work_logs',
    'account_categories',
    'account_entries',
    'site_issues',
    'concrete_consumption',
    'custom_tracking_definitions',
    'custom_tracking_entries',
    'audit_events'
  ] loop
    execute format('revoke all on public.%I from anon', table_name);
    execute format(
      'grant select, insert, update, delete on public.%I to authenticated',
      table_name
    );
  end loop;
end;
$$;

revoke insert, update, delete on public.audit_events from authenticated;
revoke delete on public.organizations from authenticated;
revoke delete on public.projects from authenticated;
revoke delete on public.custom_tracking_entries from authenticated;
