begin;
-- Confirmation metadata only. No raw payment details and no entitlement writes.
create table public.subscription_payment_method_updates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  project_id uuid not null,
  actor uuid not null references public.profiles(id),
  mode text not null check (mode in ('test','live')),
  subscription_id text not null check (subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  baseline jsonb not null check (jsonb_typeof(baseline) = 'object'),
  state text not null default 'open' check (state in ('open','pending','verified','closed','review')),
  payment_id text unique,
  token_id text,
  method_binding text,
  masked_method text,
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  foreign key (organization_id,project_id) references public.projects(organization_id,id)
);
create unique index payment_method_one_open on public.subscription_payment_method_updates(project_id,mode)
  where state in ('open','pending','review');
create index payment_method_site_history on public.subscription_payment_method_updates(project_id,mode,created_at desc);
alter table public.subscription_payment_method_updates enable row level security;
-- Only authenticated, owner-checked server routes use this table. Browser roles
-- cannot manufacture a confirmation, change a binding or read other sites.
revoke all on public.subscription_payment_method_updates from public,anon,authenticated;
grant select,insert,update on public.subscription_payment_method_updates to service_role;
comment on table public.subscription_payment_method_updates is 'Server-only Razorpay method update confirmations; never a source of paid access.';
commit;
