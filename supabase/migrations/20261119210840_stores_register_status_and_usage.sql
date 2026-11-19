set local lock_timeout = '5s';

-- Use the existing three-state status enum for Store items only.
alter table public.store_items alter column status drop default;
alter table public.store_items alter column status type public.machine_status
  using status::text::public.machine_status;
alter table public.store_items alter column status set default 'active'::public.machine_status;

-- A usage correction changes the mark while retaining legacy details.
alter table public.store_usage drop constraint store_usage_unused_check;

create function private.guard_unused_store_details()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not new.used and (new.quantity is not null or new.team is not null or new.work_area is not null) then
    if tg_op = 'INSERT' then
      raise exception 'Only previously saved details can be kept for an unused item.' using errcode = '23514';
    end if;
    if (new.quantity is not null and new.quantity is distinct from old.quantity)
      or (new.team is not null and new.team is distinct from old.team)
      or (new.work_area is not null and new.work_area is distinct from old.work_area) then
      raise exception 'Only previously saved details can be kept for an unused item.' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

revoke all on function private.guard_unused_store_details() from public, anon, authenticated;
create trigger store_usage_guard_unused_details before insert or update on public.store_usage
  for each row execute function private.guard_unused_store_details();

-- The older versioned form stores the item ID in its saved field values.
create function private.guard_store_item_history()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.default_tracking_entries entry
    where entry.project_id = old.project_id and entry.metric_id = 'stores'
      and entry.field_values->>'storeItemId' = old.id::text
  ) then
    raise exception 'This item has usage history. Change its status instead.' using errcode = '23503';
  end if;
  return old;
end $$;

revoke all on function private.guard_store_item_history() from public, anon, authenticated;
create trigger store_items_guard_history before delete on public.store_items
  for each row execute function private.guard_store_item_history();

create or replace function public.store_usage_items(target_project_id uuid)
returns table(id uuid, name text, status text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (
    private.can_view_tracking_metric(target_project_id, 'stores')
    or private.can_view_tracking_metric(target_project_id, 'store-items')
  ) then
    raise exception 'Store item access denied.' using errcode = '42501';
  end if;
  return query
    select item.id, item.name, initcap(item.status::text), item.created_at
    from public.store_items item
    where item.project_id = target_project_id
    order by lower(item.name), item.id;
end $$;

create policy default_tracking_entries_delete_store_usage
  on public.default_tracking_entries
  for delete to authenticated
  using (
    metric_id = 'stores'
    and coalesce(field_values->>'storeItemId', '') <> ''
    and field_values->>'used' in ('Yes','No')
    and private.can_enter_tracking_metric(project_id, metric_id)
  );
