-- A stale Test Mode mandate may need immediate cancellation after its paid
-- period ended. The server verifies provider status and complete invoice
-- history before calling this claim; a reviewed, uncertain earlier attempt
-- cannot be retried for at least a minute.
create function public.request_razorpay_test_stalled_cancellation(target_link uuid, actor uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare company uuid; claimed uuid;
begin
  select organization_id into company from public.razorpay_test_subscriptions
    where id=target_link and subscription_id is not null;
  perform 1 from public.organizations where id=company and status='active' for update;
  if not found or not exists(select 1 from public.organization_memberships
    where organization_id=company and profile_id=actor and status='approved' and role='super_admin') then
    raise exception 'Company Super Admin required.' using errcode='42501';
  end if;
  insert into public.razorpay_test_subscription_management(link_id,organization_id)
    values(target_link,company) on conflict do nothing;
  update public.razorpay_test_subscription_management
    set cancellation_state='requested',cancellation_actor=actor,
      cancellation_requested_at=now(),updated_at=now()
    where link_id=target_link and (
      cancellation_state='none' or
      (cancellation_state='review' and updated_at < now()-interval '1 minute'))
    returning link_id into claimed;
  return claimed is not null;
end;
$$;
revoke all on function public.request_razorpay_test_stalled_cancellation(uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.request_razorpay_test_stalled_cancellation(uuid,uuid) to service_role;
