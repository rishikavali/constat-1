-- Branch before accessing project_memberships.profile_id: this guard is also
-- attached to projects, whose row type has no profile_id field.
create or replace function private.guard_site_deletion()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target uuid; targets uuid[] := '{}';
begin
  if tg_op = 'DELETE' and tg_table_name = 'project_memberships' then
    if not exists (select 1 from auth.users where id = old.profile_id) then
      return old;
    end if;
  end if;
  if tg_op <> 'INSERT' then
    targets := array_append(targets, (to_jsonb(old)->>case when tg_table_name='projects' then 'id' else 'project_id' end)::uuid);
  end if;
  if tg_op <> 'DELETE' then
    targets := array_append(targets, (to_jsonb(new)->>case when tg_table_name='projects' then 'id' else 'project_id' end)::uuid);
  end if;
  for target in select distinct x from unnest(targets) x order by x loop
    perform 1 from public.projects where id = target for share;
    if private.site_deletion_started(target)
      and not (tg_op = 'DELETE' and private.site_purge_authorized(target))
    then
      raise exception 'Site deletion is in progress or complete. No site changes are allowed.' using errcode='42501';
    end if;
  end loop;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
