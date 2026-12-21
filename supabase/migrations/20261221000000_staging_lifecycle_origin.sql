do $migration$
declare
  job_name constant text := 'constat-staging-site-lifecycle';
begin
  if private.payment_mode() is distinct from 'test' then
    raise exception 'This scheduler is staging-only.';
  end if;

  -- pg_cron updates by (jobname, username). A hidden or differently owned
  -- job could otherwise keep sending the worker token to the former host.
  if pg_catalog.row_security_active('cron.job') then
    raise exception 'Cannot verify the lifecycle job while cron.job rows are filtered.';
  end if;
  if exists (select 1 from cron.job where jobname = job_name
             and (username <> current_user or database <> current_database())) then
    raise exception 'Check the existing lifecycle job owner and database before rescheduling.';
  end if;

  perform cron.schedule(job_name, '* * * * *', $job$
    select net.http_post(
      url := origin.decrypted_secret || '/api/sites/lifecycle-expiry',
      headers := jsonb_build_object('Content-Type', 'application/json',
                                    'Authorization', 'Bearer ' || worker.decrypted_secret),
      body := '{}'::jsonb, timeout_milliseconds := 55000)
    from vault.decrypted_secrets as origin
    join vault.decrypted_secrets as worker on worker.name = 'constat_lifecycle_worker'
    where origin.name = 'constat_staging_website_origin'
      and origin.decrypted_secret ~ '^https://[a-z0-9-]+([.][a-z0-9-]+)+$'
      and length(worker.decrypted_secret) = 64
      and private.payment_mode() = 'test'
      and exists (select 1 from public.due_site_subscription_holds());
  $job$);
end
$migration$;
