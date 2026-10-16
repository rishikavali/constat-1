-- A legacy partial Test Mode refund is evidence, not cancellation/completion.
-- Re-evaluate access from the verified charge without clearing any refund marker,
-- rewriting dates, or targeting a particular account/site. Live policy is unchanged.
create function private.paid_period_refund_eligible(mode text, provider_payment text)
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
  if mode='test' then
    return exists(select 1 from public.razorpay_test_entitlement_periods e
      join public.razorpay_test_charges c on c.payment_id=e.payment_id and c.link_id=e.link_id
        and c.period_start=e.period_start and c.period_end=e.period_end
      join public.razorpay_test_subscriptions l on l.id=e.link_id and l.organization_id=e.organization_id
      where e.payment_id=provider_payment and l.provider_mode='test'
        and c.currency='INR' and c.amount_paise=l.expected_amount_paise and c.amount_paise>0
        and e.refund_amount_paise<c.amount_paise);
  elsif mode='live' then
    return exists(select 1 from public.razorpay_live_entitlement_periods e
      where e.payment_id=provider_payment and e.refund_review_at is null);
  end if;
  return false;
end;
$$;
revoke all on function private.paid_period_refund_eligible(text,text) from public,anon,authenticated,service_role;

-- Preserve every existing date, membership, completion, binding and provider
-- validation check. Fail rather than silently patch an unexpected definition.
do $$ declare definition text; previous text; begin
  select pg_get_functiondef('private.billing_project_covered(uuid)'::regprocedure) into definition;
  previous:=definition;
  definition:=replace(definition,
    'e.period_end>now() and e.refund_review_at is null)'||
    E'\n    when ''live''',
    'e.period_end>now() and private.paid_period_refund_eligible(''test'',e.payment_id))'||
    E'\n    when ''live''');
  if definition=previous then raise exception 'Review paid coverage function before migrating'; end if;
  execute definition;

  select pg_get_functiondef('private.site_renewal_details(uuid)'::regprocedure) into definition;
  if position('e.refund_review_at is not null' in definition)=0 then raise exception 'Review renewal details before migrating'; end if;
  definition:=replace(definition,'e.refund_review_at is not null','not private.paid_period_refund_eligible(private.payment_mode(),e.payment_id)');
  definition:=replace(definition,'e.refund_review_at is null','private.paid_period_refund_eligible(private.payment_mode(),e.payment_id)');
  execute definition;

  select pg_get_functiondef('public.project_test_entitlement_status(uuid)'::regprocedure) into definition;
  if position('e.refund_review_at is not null' in definition)=0 then raise exception 'Review Test Mode status before migrating'; end if;
  execute replace(definition,'e.refund_review_at is not null','not private.paid_period_refund_eligible(''test'',e.payment_id)');

  select pg_get_functiondef('public.begin_site_subscription_hold(uuid,uuid,text,jsonb,uuid)'::regprocedure) into definition;
  if position('period_end=$3 and refund_review_at is null' in definition)=0 then raise exception 'Review completion verification before migrating'; end if;
  execute replace(definition,'period_end=$3 and refund_review_at is null',
    'period_end=$3 and private.paid_period_refund_eligible(private.payment_mode(),payment_id)');

  select pg_get_functiondef('public.settle_razorpay_test_charge(text,jsonb,timestamptz)'::regprocedure) into definition;
  if position('if refunded=0 and prior.refund_review_at is null then' in definition)=0
    or position('when refunded>0 or prior.refund_review_at is not null' in definition)=0 then
    raise exception 'Review Test Mode settlement before migrating'; end if;
  definition:=replace(definition,'if refunded=0 and prior.refund_review_at is null then',
    'if private.paid_period_refund_eligible(''test'',c.payment_id) then');
  definition:=replace(definition,'when refunded>0 or prior.refund_review_at is not null',
    'when not private.paid_period_refund_eligible(''test'',c.payment_id)');
  execute definition;
end $$;
-- Settlement still stores the greatest provider-confirmed refund amount and
-- original review timestamp. Replays cannot undo a cumulative full refund.
-- Existing legacy periods take effect through reads: no data backfill is needed.
