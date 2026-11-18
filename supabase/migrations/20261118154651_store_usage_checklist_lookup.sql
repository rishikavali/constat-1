-- Usage grants permit marking the checklist without exposing inventory
-- quantities or granting access to edit the Store item register.
set local lock_timeout = '5s';

create function public.store_usage_items(target_project_id uuid)
returns table(id uuid, name text, status text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (
    private.can_view_tracking_metric(target_project_id, 'stores')
    or private.can_view_tracking_metric(target_project_id, 'store-items')
  ) then
    raise exception 'Store checklist access denied.' using errcode = '42501';
  end if;
  return query
    select item.id, item.name,
      case when item.status::text = 'active' then 'Active' else 'Inactive' end,
      item.created_at
    from public.store_items item
    where item.project_id = target_project_id
    order by lower(item.name), item.id;
end $$;

revoke all on function public.store_usage_items(uuid) from public, anon;
grant execute on function public.store_usage_items(uuid) to authenticated;
