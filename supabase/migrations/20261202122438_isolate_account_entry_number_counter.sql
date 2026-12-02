begin;

-- Finish any inserts using the old allocator before switching to the new one.
set local lock_timeout = '5s';
lock table public.account_entries in share row exclusive mode;

create table private.project_account_number_counters (
  project_id uuid primary key,
  organization_id uuid not null,
  next_account_number integer not null check (next_account_number > 0),
  foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete cascade
);

revoke all on table private.project_account_number_counters from public, anon, authenticated, service_role;

comment on column public.projects.next_account_number is
  'Legacy starting value for the private account number counter, used only on its first allocation.';

create or replace function private.assign_account_entry_number()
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
    -- Site guards hold FOR SHARE on projects before definition capture takes
    -- its advisory lock. Never upgrade that row lock to allocate a number.
    insert into private.project_account_number_counters as counter (
      project_id, organization_id, next_account_number
    )
    select id, organization_id, next_account_number + 1
    from public.projects
    where id = new.project_id and organization_id = new.organization_id
    on conflict (project_id) do update
      set next_account_number = counter.next_account_number + 1
    returning next_account_number - 1 into sequence_number;

    if sequence_number is null then
      raise exception 'The selected project does not exist.';
    end if;
    new.entry_number := 'SITE-' || lpad(sequence_number::text, 4, '0');
  end if;
  return new;
end;
$$;

commit;
