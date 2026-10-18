-- Customers can submit suggestions, while only the ConStat operator can read them
-- through the Supabase project administration tools.
create table public.feedback_submissions (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  profile_id uuid not null,
  organization_id uuid references public.organizations(id) on delete set null,
  message text not null check (char_length(btrim(message)) between 10 and 2000),
  page_path text not null check (char_length(page_path) between 1 and 200 and page_path ~ '^/[A-Za-z0-9/_-]*$'),
  created_at timestamptz not null default now(),
  constraint feedback_submissions_once unique (profile_id, request_id)
);

create index feedback_submissions_recent_user
  on public.feedback_submissions (profile_id, created_at desc);

alter table public.feedback_submissions enable row level security;
revoke all on public.feedback_submissions from public, anon, authenticated, service_role;
grant insert on public.feedback_submissions to authenticated;

create policy feedback_submissions_insert
  on public.feedback_submissions for insert to authenticated
  with check (
    profile_id = (select auth.uid())
    and (organization_id is null or exists (
      select 1 from public.organization_memberships membership
      where membership.profile_id = (select auth.uid())
        and membership.organization_id = feedback_submissions.organization_id
        and membership.status = 'approved'
    ))
  );

create function private.prepare_feedback_submission()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or (auth.jwt() ->> 'is_anonymous')::boolean is true then
    raise exception 'Sign in before sending feedback.' using errcode = '42501';
  end if;

  -- The browser cannot choose an identity or attribute feedback to an
  -- unrelated company. A missing company resolves to an approved membership.
  new.profile_id := actor;
  if new.organization_id is not null and not exists (
    select 1 from public.organization_memberships membership
    where membership.profile_id = actor
      and membership.organization_id = new.organization_id
      and membership.status = 'approved'
  ) then
    raise exception 'Company access is not available.' using errcode = '42501';
  end if;
  if new.organization_id is null then
    select membership.organization_id into new.organization_id
    from public.organization_memberships membership
    where membership.profile_id = actor and membership.status = 'approved'
    order by membership.created_at, membership.organization_id
    limit 1;
  end if;

  new.message := btrim(new.message);
  new.created_at := clock_timestamp();
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text, 919031));

  -- A retry of the same request reaches the uniqueness constraint and can
  -- be acknowledged idempotently by the API without consuming another slot.
  if not exists (
    select 1 from public.feedback_submissions submission
    where submission.profile_id = actor and submission.request_id = new.request_id
  ) then
    if (select count(*) from public.feedback_submissions submission
        where submission.profile_id = actor and submission.created_at > now() - interval '10 minutes') >= 3
       or (select count(*) from public.feedback_submissions submission
        where submission.profile_id = actor and submission.created_at > now() - interval '1 day') >= 20 then
      raise exception 'Feedback limit reached. Please try again later.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.prepare_feedback_submission() from public, anon, authenticated, service_role;
create trigger feedback_submissions_prepare
  before insert on public.feedback_submissions
  for each row execute function private.prepare_feedback_submission();
