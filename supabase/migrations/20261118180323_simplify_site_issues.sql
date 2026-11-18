-- Simplified issue entry keeps historical metadata while making old classification optional.
alter table public.site_issues
  alter column type drop not null,
  alter column severity drop not null,
  alter column description set default '',
  add column resolved_at timestamptz;

alter table public.site_issues drop constraint site_issues_description_check;
alter table public.site_issues add constraint site_issues_description_check
  check (char_length(description) <= 2000);

create or replace function private.normalize_issue_resolution()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'resolved' then
    new.resolved_date := coalesce(new.resolved_date, current_date);
    if tg_op = 'INSERT' then
      new.resolved_at := now();
    elsif old.status is distinct from 'resolved' then
      new.resolved_at := now();
    end if;
  else
    new.resolved_date := null;
    new.resolved_at := null;
  end if;
  return new;
end;
$$;

create function private.set_issue_reporter()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      select p.full_name into new.reported_by_name
      from public.profiles p where p.id = auth.uid();
    end if;
  else
    new.reported_by_name := old.reported_by_name;
  end if;
  return new;
end;
$$;

revoke all on function private.set_issue_reporter() from public, anon, authenticated;

create trigger site_issues_set_reporter
before insert or update on public.site_issues
for each row execute function private.set_issue_reporter();
