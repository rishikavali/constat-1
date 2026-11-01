-- Return the same verified reporting boundary with the site-access check the
-- workspace already performs. This removes a second HTTP request and its
-- sequential auth, subscription-link and entitlement reads from page loading.
-- No period, subscription, site or operational record is changed.
create or replace function public.project_renewal_status(target_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  h public.site_subscription_holds%rowtype;
  p public.projects%rowtype;
  result jsonb;
  access_status text;
  payment_mode text;
  first_start timestamptz;
  reporting_start text;
  reporting_basis text;
begin
  if not private.can_view_billing_project(target_project_id) then
    raise exception 'Site access is not available.' using errcode='42501';
  end if;
  select * into h from public.site_subscription_holds where project_id=target_project_id;
  access_status:=public.project_billing_access_status(target_project_id);
  result:=private.site_renewal_details(target_project_id)||jsonb_build_object(
    'access',access_status,
    'billingHold',case when h.phase='active' and exists(
      select 1 from public.projects where id=target_project_id and status='completed'
    ) then null else h.phase end,
    'billingHoldError',h.last_error,
    'originalBillingDate',h.next_charge_at
  );
  if private.site_deletion_started(target_project_id) then
    result:=result||jsonb_build_object(
      'deleting',true,'access','history','canTrack',false,'renewalNeeded',false
    );
  end if;

  if access_status in ('covered','legacy','completed','history') then
    select * into p from public.projects where id=target_project_id;
    payment_mode:=private.payment_mode();
    if payment_mode in ('test','live') then
      -- All historical bindings count, including refunded periods. This is the
      -- earliest verified start, not current stock or current write access.
      execute format('select min(e.period_start)
        from public.razorpay_%s_entitlement_periods e
        join public.razorpay_%s_subscription_sites s
          on s.link_id=e.link_id and s.organization_id=e.organization_id
        where s.project_id=$1 and s.organization_id=$2 and e.period_start<=now()',
        payment_mode,payment_mode)
        into first_start using target_project_id,p.organization_id;
      if first_start is not null then
        reporting_start:=to_char(first_start at time zone 'Asia/Kolkata','YYYY-MM-DD');
        reporting_basis:='first_verified_paid_period';
      elsif not p.requires_payment and access_status='legacy' and
          p.start_date is not null and
          p.start_date<=(now() at time zone 'Asia/Kolkata')::date then
        reporting_start:=p.start_date::text;
        reporting_basis:='legacy_site_start';
      end if;
    end if;
  end if;
  return result||jsonb_build_object(
    'reportingStart',reporting_start,'reportingBasis',reporting_basis
  );
end $$;

-- Keep the existing authenticated-only RPC grant explicit after replacement.
revoke all on function public.project_renewal_status(uuid) from public,anon;
grant execute on function public.project_renewal_status(uuid) to authenticated;
