-- New fills record their total amount directly. Existing prices and records stay intact.
alter table public.diesel_logs
  add column total_amount numeric(20, 2);

alter table public.diesel_logs
  add constraint diesel_logs_total_amount_check
  check (total_amount is null or (total_amount >= 0 and total_amount <= 1000000000));

-- An entered amount of zero has a valid zero derived legacy price.
alter table public.diesel_logs drop constraint diesel_logs_cost_check;
alter table public.diesel_logs
  add constraint diesel_logs_cost_check
  check (cost_per_litre >= 0 and cost_per_litre <= 1000000000);
