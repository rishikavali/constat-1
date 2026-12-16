set local lock_timeout = '5s';

alter table public.labour_attendance add column labour_zones jsonb;
alter table public.default_tracking_entries add column labour_zones jsonb;

-- A legacy writer can update notes without sending zones. Keep the breakdown
-- and derive the total again, including when that writer sends its old total.
create function private.derive_labour_zone_total() returns trigger
language plpgsql set search_path = '' as $$
declare
  zone jsonb;
  headcount numeric;
  total numeric := 0;
begin
  if tg_op = 'UPDATE' then
    new.labour_zones := coalesce(new.labour_zones, old.labour_zones);
  end if;
  if new.labour_zones is null then return new; end if;

  if tg_table_name = 'default_tracking_entries' then
    if new.metric_id <> 'labour' or not (
      exists (select 1 from jsonb_array_elements(new.definition->'parameters') p
        where p->>'id' = 'count' and p->>'dataType' = 'number' and p->>'unit' = 'people')
      and exists (select 1 from jsonb_array_elements(new.definition->'parameters') p
        where p->>'id' = 'date' and p->>'dataType' = 'date' and coalesce(p->>'unit', '') = '')
    ) then
      raise exception 'This record does not use daily labour counts.' using errcode = '23514';
    end if;
  end if;

  if jsonb_typeof(new.labour_zones) <> 'array' then
    raise exception 'Enter at least one labour zone.' using errcode = '23514';
  end if;
  if jsonb_array_length(new.labour_zones) not between 1 and 100 then
    raise exception 'Enter between 1 and 100 labour zones.' using errcode = '23514';
  end if;
  for zone in select value from jsonb_array_elements(new.labour_zones) loop
    if jsonb_typeof(zone) is distinct from 'object' then
      raise exception 'Enter a description and a whole-number count for each zone.' using errcode = '23514';
    end if;
    if jsonb_typeof(zone->'description') is distinct from 'string' or
       zone->>'description' !~ '[^[:space:]]' or char_length(zone->>'description') > 2000 or
       jsonb_typeof(zone->'count') is distinct from 'number' or zone - 'description' - 'count' <> '{}'::jsonb then
      raise exception 'Enter a description and a whole-number count for each zone.' using errcode = '23514';
    end if;
    headcount := (zone->>'count')::numeric;
    if headcount < 0 or headcount <> trunc(headcount) then
      raise exception 'Labour zone counts must be non-negative whole numbers.' using errcode = '23514';
    end if;
    total := total + headcount;
  end loop;
  if total > 100000 then
    raise exception 'Total labourers must be 100,000 or fewer.' using errcode = '23514';
  end if;
  if tg_table_name = 'labour_attendance' then
    new.labour_count := total::integer;
  else
    new.field_values := jsonb_set(new.field_values, '{count}', to_jsonb(total::integer::text), true);
  end if;
  return new;
end;
$$;

revoke execute on function private.derive_labour_zone_total() from public, anon, authenticated;
create trigger b_labour_zone_total before insert or update on public.labour_attendance
  for each row execute function private.derive_labour_zone_total();
create trigger b_labour_zone_total before insert or update on public.default_tracking_entries
  for each row execute function private.derive_labour_zone_total();
