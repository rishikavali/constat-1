-- Reuse projects_update_admin and the existing completed/expired-site gates.
-- Never grant access to identifiers, legacy dates or billing-related columns.
grant update (name, location, description) on public.projects to authenticated;

-- Legacy manual dates remain unchanged on existing rows. New rows have no
-- manual date: the UI derives Start date from verified payment/invoice evidence.
alter table public.projects alter column start_date drop not null;
alter table public.registration_checkouts alter column start_date drop not null;

create function private.guard_manual_site_start() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op='INSERT' then new.start_date:=null;
  elsif new.start_date is distinct from old.start_date then
    raise exception 'Start date is derived from verified payment evidence.' using errcode='42501';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_manual_site_start() from public,anon,authenticated;
create trigger projects_guard_manual_start before insert or update of start_date on public.projects
  for each row execute function private.guard_manual_site_start();

-- Keep RPC signatures, authorization, idempotency and subscription behavior.
-- Old clients may still send starts; ignore it instead of persisting it.
do $$ declare signature text; definition text; begin
  foreach signature in array array[
    'public.create_pending_paid_site(uuid,uuid,text,text,text,date,text)',
    'public.create_pending_live_paid_site(uuid,uuid,text,text,text,date,text)'
  ] loop
    definition:=pg_get_functiondef(signature::regprocedure);
    if position('p.start_date<>starts' in definition)=0 or position('site_location),starts,' in definition)=0 then
      raise exception 'Unexpected pending-site definition: %',signature;
    end if;
    definition:=replace(definition,' or p.start_date<>starts','');
    definition:=replace(definition,'site_location),starts,','site_location),null,');
    definition:=replace(definition,'starts date, details','starts date DEFAULT NULL::date, details');
    execute definition;
  end loop;
  definition:=pg_get_functiondef('public.reserve_registration_checkout(uuid,text,text,text,text,date,text,text)'::regprocedure);
  if position('or r.start_date is distinct from starts' in definition)=0 or position('site_location),starts)' in definition)=0 then
    raise exception 'Unexpected registration reservation definition.';
  end if;
  definition:=replace(definition,'or r.start_date is distinct from starts','');
  definition:=replace(definition,'site_location),starts)','site_location),null)');
  execute definition;
end $$;
