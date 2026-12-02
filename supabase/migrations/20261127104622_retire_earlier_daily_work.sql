begin;

set local lock_timeout = '5s';

-- Quiesce legacy writes before the final inventory. A new record needs a
-- history plan before the application removes access to this register.
lock table public.work_logs, public.default_tracking_entries in share row exclusive mode;
do $$
begin
  if exists (select 1 from public.work_logs)
    or exists (select 1 from public.default_tracking_entries where metric_id = 'work') then
    raise exception 'Earlier Daily Work still has records. Preserve access to their history before retiring it.';
  end if;
end;
$$;

create function private.block_earlier_daily_work_insert() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Earlier Daily Work is retired. Open Work Sheet to record current work.' using errcode = '23514';
end;
$$;

revoke all on function private.block_earlier_daily_work_insert() from public, anon, authenticated;

create trigger b_block_earlier_daily_work_insert
before insert on public.work_logs
for each row execute function private.block_earlier_daily_work_insert();

create trigger b_block_earlier_daily_work_insert
before insert on public.default_tracking_entries
for each row when (new.metric_id = 'work')
execute function private.block_earlier_daily_work_insert();

commit;
